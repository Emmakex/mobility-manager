#!/usr/bin/env bash
# Encrypted local snapshot and isolated PostgreSQL restore. Never restore into live DB.
set -Eeuo pipefail
set +x
umask 077
MODE="${1:-}"
[[ "$(id -u)" != 0 && ( "$#" == 1 || ( "$#" == 2 && ( "$2" == dual || "$2" == enrolled || "$2" == active ) ) ) ]] || { echo OPERATOR_REQUIRED; exit 1; }
case "$MODE" in
  apply) [[ "${GITHUB_ACTIONS:-}" != true ]] || exit 1;;
  lab) [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1;;
  *) echo INVALID_MODE; exit 1;;
esac
DUAL="${2:-}"
CHECK=live-enrolled
if [[ "$DUAL" == active ]]; then CHECK=live-active; fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MOBILITY_IDENTITY_DIR="$HOME/.mobility-identity-staging"
DIR="$MOBILITY_IDENTITY_DIR"
PROJECT=mobility-identity-staging
PG_IMAGE="postgres@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73"
COMPOSE=(docker compose --project-name "$PROJECT" --file "$ROOT/deploy/identity/compose.yml")
fail(){ echo "$1" >&2; exit 1; }
for cmd in gpg docker python3 openssl tar flock; do command -v "$cmd" >/dev/null || fail BACKUP_TOOL_MISSING; done
[[ -d "$DIR" && ! -L "$DIR" && "$(stat -c '%u:%a' "$DIR")" == "$(id -u):700" ]] || fail PRIVATE_DIR_MISMATCH
exec 9>"$DIR/.tls-rotation.lock"
flock -n 9 || fail TLS_MAINTENANCE_BUSY
DB="$("${COMPOSE[@]}" ps -q postgres)"
[[ -n "$DB" ]] || fail DATABASE_MISSING
DB="$(docker inspect --format '{{.Id}}' "$DB")"
[[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$DB")" == "$PROJECT" && "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$DB")" == postgres ]] || fail DATABASE_PROJECT_MISMATCH
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$DB")" == healthy ]] || fail DATABASE_NOT_HEALTHY
[[ "$(docker inspect --format '{{.Config.Image}}' "$DB")" == "$PG_IMAGE" ]] || fail DATABASE_IMAGE_MISMATCH
[[ "$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$DB")" =~ ^(\{\}|null)$ ]] || fail DATABASE_PORT_EXPOSURE
[[ "$(docker inspect --format '{{.HostConfig.PublishAllPorts}}' "$DB")" == false ]] || fail DATABASE_PUBLISH_ALL
COUNT="$(docker exec "$DB" psql -X -At -v ON_ERROR_STOP=1 -U mobilityidentity -d mobilityidentity -c "SELECT count(*) FROM realm WHERE name='mobility-connection';")"
if [[ "$DUAL" == dual || "$DUAL" == enrolled || "$DUAL" == active ]]; then
  [[ "$COUNT" == 1 && "$(node --version)" == v22.16.0 ]] || fail DUAL_BACKUP_BASELINE_INVALID
  [[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 4194304 ]] || fail ISSUER_RESTORE_MEMORY_HEADROOM
  CONNECTION="$HOME/.mobility-connection-staging"
  [[ -f "$CONNECTION/public-identity.json" && ! -L "$CONNECTION/public-identity.json" ]] || fail CONNECTION_PUBLIC_IDENTITY_MISSING
  # The legacy dual mode is intentionally limited to the disabled-owner, pre-gateway stage.
  if [[ "$DUAL" == dual ]]; then
    python3 "$ROOT/scripts/check-private-connection-realm.py" live
    [[ ! -e /etc/mobility-connection && ! -L /etc/mobility-connection ]] || fail GATEWAY_BACKUP_FORMAT_REQUIRED
  fi
else
  [[ "$COUNT" == 0 ]] || fail DUAL_BACKUP_REQUIRED
fi
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 2097152 ]] || fail RESTORE_MEMORY_HEADROOM
df -Pk "$HOME" | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail BACKUP_DISK_HEADROOM
if [[ "$MODE" == apply ]]; then
  sudo -n -k true || fail NONINTERACTIVE_SUDO_UNAVAILABLE
  read -r -s -p "Backup passphrase (20+ characters, keep offline): " PASS </dev/tty; echo
  read -r -s -p "Confirm backup passphrase: " CONFIRM </dev/tty; echo
  [[ "$PASS" == "$CONFIRM" && "${#PASS}" -ge 20 ]] || fail BACKUP_PASSPHRASE_INVALID
  unset CONFIRM
else
  PASS="$(openssl rand -hex 32)"
fi
WORK="$(mktemp -d "$HOME/.mobility-backup-work.XXXXXXXX")"
LAB=""
OUT=""
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ -n "$LAB" ]]; then
    docker rm -f -v "$LAB" >/dev/null 2>&1 || { echo RESTORE_LAB_CLEANUP_REQUIRED >&2; rc=1; }
  fi
  unset PASS
  rm -rf -- "$WORK"
  if [[ "$rc" != 0 ]]; then
    echo MOBILITY_BACKUP_NOT_CERTIFIED >&2
    if [[ -n "$OUT" ]]; then printf 'Private candidate directory: %s\n' "$OUT" >&2; fi
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -m 700 "$WORK/data" "$WORK/gpg" "$WORK/restore"
export GNUPGHOME="$WORK/gpg"
NAMES=(config.json realm.json postgres.env keycloak.env tls.crt tls.key public-identity.json)
for name in "${NAMES[@]}"; do
  [[ -f "$DIR/$name" && ! -L "$DIR/$name" && "$(stat -c '%u' "$DIR/$name")" == "$(id -u)" ]] || fail BACKUP_SOURCE_FILE_INVALID
  install -m 0600 "$DIR/$name" "$WORK/data/$name"
done
if [[ "$MODE" == apply ]]; then
  sudo -n -k cat /etc/mobility-runtime/runtime.env > "$WORK/data/runtime.env"
  NAMES+=(runtime.env)
fi
if [[ "$DUAL" == dual || "$DUAL" == enrolled || "$DUAL" == active ]]; then
  for name in private.json realm.json public-identity.json; do
    [[ -f "$CONNECTION/$name" && ! -L "$CONNECTION/$name" && "$(stat -c '%u' "$CONNECTION/$name")" == "$(id -u)" ]] || fail CONNECTION_BACKUP_FILE_INVALID
    [[ "$(stat -c '%s' "$CONNECTION/$name")" -le 65536 ]] || fail CONNECTION_BACKUP_FILE_TOO_LARGE
    install -m 0600 "$CONNECTION/$name" "$WORK/data/connection-$name"
    NAMES+=("connection-$name")
  done
fi
if [[ "$DUAL" == enrolled || "$DUAL" == active ]]; then
  python3 "$ROOT/scripts/check-private-connection-realm.py" "$CHECK" "$WORK/data"
  NAMES+=(connection-owner-enrollment.json)
  mkdir -m 700 "$WORK/project-resource" "$WORK/project-proxy"
  python3 "$ROOT/scripts/prepare_connection_resource.py" "$WORK/project-resource"
  PROFILE=status
  if [[ "$DUAL" == active ]]; then PROFILE=status-web; fi
  python3 "$ROOT/scripts/prepare_proxy_public_config.py" "$WORK/project-proxy" "$PROFILE"
  if [[ "$MODE" == apply ]]; then
    for name in resource.json issuer-trust.pem proxy-callback.json; do
      sudo -n test -f "/etc/mobility-connection/$name"
      sudo -n test ! -L "/etc/mobility-connection/$name"
    done
    sudo -n cmp -s "$WORK/project-resource/resource.json" /etc/mobility-connection/resource.json || fail GATEWAY_RESOURCE_PROJECTION_MISMATCH
    sudo -n cmp -s "$WORK/project-resource/issuer-trust.pem" /etc/mobility-connection/issuer-trust.pem || fail GATEWAY_TRUST_PROJECTION_MISMATCH
    sudo -n cmp -s "$WORK/project-proxy/proxy-callback.json" /etc/mobility-connection/proxy-callback.json || fail PROXY_CALLBACK_PROJECTION_MISMATCH
    echo MOBILITY_INSTALLED_STATUS_PROJECTION_MATCH
  fi
  if [[ "$DUAL" == active ]]; then
    install -m 0600 "$WORK/project-proxy/proxy-callback.json" "$WORK/data/connection-proxy-callback.json"
    NAMES+=(connection-proxy-callback.json)
    echo MOBILITY_ACTIVE_WEB_PROXY_PROJECTION_CAPTURED
  fi
fi
# Logical consistent snapshot of the dedicated database. No live SQL mutation.
docker exec "$DB" pg_dump -U mobilityidentity -d mobilityidentity -Fc --no-owner --no-acl > "$WORK/data/identity.dump" 2>"$WORK/dump.stderr" || fail DATABASE_DUMP_FAILED
[[ -s "$WORK/data/identity.dump" && "$(stat -c '%s' "$WORK/data/identity.dump")" -le 104857600 ]] || fail BACKUP_DUMP_SIZE
NAMES+=(identity.dump)
if [[ "$DUAL" == enrolled || "$DUAL" == active ]]; then
  python3 "$ROOT/scripts/check-private-connection-realm.py" "$CHECK" "$WORK/data"
fi
BACKUPS="$HOME/.mobility-backups"
if [[ ! -e "$BACKUPS" && ! -L "$BACKUPS" ]]; then mkdir -m 700 "$BACKUPS"; fi
[[ -d "$BACKUPS" && ! -L "$BACKUPS" && "$(stat -c '%u:%a' "$BACKUPS")" == "$(id -u):700" ]] || fail BACKUP_DESTINATION_INVALID
OUT="$(mktemp -d "$BACKUPS/identity.XXXXXXXX")"
GPG=(gpg --no-options --batch --no-tty --pinentry-mode loopback --no-symkey-cache --passphrase-fd 3)
tar -C "$WORK/data" -cf - "${NAMES[@]}" |
  "${GPG[@]}" --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA256 --output "$OUT/candidate.tar.gpg" 3<<<"$PASS" 2>"$WORK/encrypt.stderr" || fail BACKUP_ENCRYPTION_FAILED
echo MOBILITY_IDENTITY_BACKUP_ENCRYPTED
"${GPG[@]}" --decrypt --output "$WORK/decrypted.tar" "$OUT/candidate.tar.gpg" 3<<<"$PASS" 2>"$WORK/decrypt.stderr" || fail BACKUP_DECRYPTION_FAILED
unset PASS
# Extract only the exact expected regular members; verify byte-for-byte against snapshot.
python3 - "$WORK" "${NAMES[@]}" <<'PY'
import sys,tarfile,pathlib,shutil,hashlib
work=pathlib.Path(sys.argv[1]); expected=set(sys.argv[2:])
with tarfile.open(work/"decrypted.tar","r:") as t:
    members=t.getmembers()
    assert len(members)==len(expected) and {m.name for m in members}==expected
    for m in members:
        assert m.isfile() and 0<m.size<=104857600
        with t.extractfile(m) as s, (work/"restore"/m.name).open("xb") as f:
            shutil.copyfileobj(s,f)
        for p in (work/"data"/m.name,work/"restore"/m.name):
            assert p.is_file()
        def digest(p):
            with p.open("rb") as f: return hashlib.file_digest(f,"sha256").digest()
        assert digest(work/"data"/m.name)==digest(work/"restore"/m.name)
print("MOBILITY_ENCRYPTED_BACKUP_ROUNDTRIP_OK")
PY
# No network, no host port, no persistent volume, no Keycloak or Google access.
LAB="$(docker run -d --network none --restart=no --memory 768m --cpus 1 --pids-limit 128 \
  --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=384m \
  --label com.kairoseth.mobility.backup-lab=true \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER=mobilityidentity -e POSTGRES_DB=mobilityidentity "$PG_IMAGE")"
[[ "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$LAB")" == none && "$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$LAB")" =~ ^(\{\}|null)$ ]] || fail RESTORE_LAB_NOT_ISOLATED
READY=0
for attempt in $(seq 1 60); do
  if docker exec "$LAB" pg_isready -h 127.0.0.1 -U mobilityidentity -d mobilityidentity >/dev/null 2>&1; then READY=1; break; fi
  sleep 2
done
[[ "$READY" == 1 ]] || fail RESTORE_LAB_NOT_READY
docker exec -i "$LAB" pg_restore -U mobilityidentity -d mobilityidentity --no-owner --no-acl --exit-on-error < "$WORK/restore/identity.dump" >"$WORK/restore.stdout" 2>"$WORK/restore.stderr" || fail DATABASE_RESTORE_FAILED
docker exec "$LAB" psql -X -At -v ON_ERROR_STOP=1 -U mobilityidentity -d mobilityidentity -c \
  "SELECT u.id FROM user_entity u JOIN client c ON u.service_account_client_link=c.id JOIN realm r ON c.realm_id=r.id WHERE r.name='mobility-workload' AND c.client_id='mobility-workload' AND u.username='service-account-mobility-workload';" > "$WORK/restored-subject" 2>"$WORK/psql.stderr" || fail RESTORE_IDENTITY_QUERY_FAILED
python3 - "$WORK" <<'PY'
import sys,pathlib,json,uuid
p=pathlib.Path(sys.argv[1]); j=json.loads((p/"restore/public-identity.json").read_text())
s=j["subject"]; uuid.UUID(s)
assert (p/"restored-subject").read_text().splitlines()==[s]
print("MOBILITY_RESTORED_SUBJECT_MATCH")
PY
echo MOBILITY_ISOLATED_POSTGRES_RESTORE_OK
docker rm -f -v "$LAB" >/dev/null
LAB=""
if [[ "$DUAL" == dual || "$DUAL" == enrolled || "$DUAL" == active ]]; then
  bash "$ROOT/scripts/restore-issuer-lab.sh" "$WORK/restore" "$DUAL"
elif [[ "$MODE" == lab ]]; then
  bash "$ROOT/scripts/restore-issuer-lab.sh" "$WORK/restore"
fi
mv "$OUT/candidate.tar.gpg" "$OUT/identity.tar.gpg"
(cd "$OUT" && sha256sum identity.tar.gpg > SHA256SUMS && sha256sum -c SHA256SUMS)
chmod 600 "$OUT/identity.tar.gpg" "$OUT/SHA256SUMS"
echo MOBILITY_PRIVATE_IDENTITY_BACKUP_OK
if [[ "$DUAL" == dual || "$DUAL" == enrolled || "$DUAL" == active ]]; then echo MOBILITY_DUAL_REALM_BACKUP_OK; fi
if [[ "$DUAL" == enrolled || "$DUAL" == active ]]; then echo MOBILITY_POST_ENROLLMENT_BACKUP_OK; fi
if [[ "$DUAL" == active ]]; then echo MOBILITY_ACTIVE_OWNER_BACKUP_OK; fi
printf 'BACKUP_DIRECTORY=%s\n' "$OUT"
echo NO_LIVE_DATABASE_RESTORE
echo NO_GOOGLE_WIF_CHANGES
