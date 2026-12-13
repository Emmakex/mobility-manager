#!/usr/bin/env bash
# Restores ONLY to new temporary containers on an internal network; no host ports.
set -Eeuo pipefail
set +x
umask 077
[[ "$(id -u)" != 0 && ( "$#" == 1 || ( "$#" == 2 && ( "$2" == dual || "$2" == enrolled || "$2" == active ) ) ) && "$(node --version)" == v22.16.0 ]] || { echo OPERATOR_NODE22_REQUIRED; exit 1; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$(realpath -e "$1")"
DUAL="${2:-}"
FEATURES=()
fail(){ echo "$1" >&2; exit 1; }
case "$DIR" in "$HOME"/.mobility-backup-work.*/restore|"$HOME"/.mobility-restore-work.*/restore) ;; *) fail RESTORE_PATH_NOT_ALLOWED;; esac
[[ -d "$DIR" && "$(stat -c '%u:%a' "$DIR")" == "$(id -u):700" ]] || fail RESTORE_DIR_PERMISSIONS
for name in config.json postgres.env keycloak.env public-identity.json tls.crt tls.key identity.dump; do
  [[ -f "$DIR/$name" && ! -L "$DIR/$name" && "$(stat -c '%u' "$DIR/$name")" == "$(id -u)" ]] || fail RESTORE_FILE_INVALID
done
if [[ "$DUAL" == dual || "$DUAL" == enrolled || "$DUAL" == active ]]; then
  for name in private.json realm.json public-identity.json; do
    p="$DIR/connection-$name"
    [[ -f "$p" && ! -L "$p" && "$(stat -c '%u:%a' "$p")" == "$(id -u):600" && "$(stat -c '%s' "$p")" -le 65536 ]] || fail CONNECTION_RESTORE_FILE_INVALID
  done
  [[ ! -e "$DIR/connection" && ! -L "$DIR/connection" ]] || fail CONNECTION_RESTORE_PATH_EXISTS
  mkdir -m 700 "$DIR/connection"
  for name in private.json realm.json public-identity.json; do
    install -m 0600 "$DIR/connection-$name" "$DIR/connection/$name"
  done
  if [[ "$DUAL" == enrolled || "$DUAL" == active ]]; then
    p="$DIR/connection-owner-enrollment.json"
    [[ -f "$p" && ! -L "$p" && "$(stat -c '%u:%a' "$p")" == "$(id -u):600" && "$(stat -c '%s' "$p")" -le 65536 ]] || fail ENROLLMENT_RESTORE_FILE_INVALID
  else
    [[ ! -e "$DIR/connection-owner-enrollment.json" && ! -L "$DIR/connection-owner-enrollment.json" ]] || fail ENROLLED_RESTORE_REQUIRED
  fi
  FEATURES=(--features=resource-indicators)
else
  for name in private.json realm.json public-identity.json; do
    [[ ! -e "$DIR/connection-$name" && ! -L "$DIR/connection-$name" ]] || fail DUAL_RESTORE_REQUIRED
  done
fi
sudo -n -k true || fail NONINTERACTIVE_SUDO_UNAVAILABLE
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 4194304 ]] || fail ISSUER_RESTORE_MEMORY_HEADROOM
df -Pk "$HOME" | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail ISSUER_RESTORE_DISK_HEADROOM
PG_IMAGE="postgres@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73"
KC_IMAGE="quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3"
docker image inspect "$PG_IMAGE" "$KC_IMAGE" >/dev/null 2>&1 || fail RESTORE_IMAGE_NOT_CACHED
WORK="$(mktemp -d "$DIR/.issuer-test.XXXXXXXX")"
DB=""; KC=""; NET=""
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ -n "$KC" ]]; then docker rm -f -v "$KC" >/dev/null 2>&1 || { echo RESTORE_ISSUER_CLEANUP_REQUIRED >&2; rc=1; }; fi
  if [[ -n "$DB" ]]; then docker rm -f -v "$DB" >/dev/null 2>&1 || { echo RESTORE_DATABASE_CLEANUP_REQUIRED >&2; rc=1; }; fi
  if [[ -n "$NET" ]]; then docker network rm "$NET" >/dev/null 2>&1 || { echo RESTORE_NETWORK_CLEANUP_REQUIRED >&2; rc=1; }; fi
  rm -rf -- "$WORK"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Validate archived DB credentials; do not apply arbitrary archived environment entries.
python3 - "$DIR" "$WORK" <<'PY'
import pathlib,sys,re
d,w=map(pathlib.Path,sys.argv[1:])
def env(p):
    rows=p.read_text().splitlines()
    pairs=[s.split("=",1) for s in rows]
    assert all(len(s)==2 for s in pairs)
    out=dict(pairs)
    assert len(out)==len(pairs)
    return out
pg=env(d/"postgres.env"); kc=env(d/"keycloak.env")
assert set(pg)=={"POSTGRES_DB","POSTGRES_USER","POSTGRES_PASSWORD"}
assert pg["POSTGRES_DB"]==pg["POSTGRES_USER"]=="mobilityidentity"
assert re.fullmatch("[a-f0-9]{64}",pg["POSTGRES_PASSWORD"])
assert kc["KC_DB_PASSWORD"]==pg["POSTGRES_PASSWORD"]
(w/"postgres.env").write_text("POSTGRES_DB=mobilityidentity\nPOSTGRES_USER=mobilityidentity\nPOSTGRES_PASSWORD="+pg["POSTGRES_PASSWORD"]+"\n")
(w/"keycloak.env").write_text("KC_DB_PASSWORD="+pg["POSTGRES_PASSWORD"]+"\n")
PY
# TLS transport key is not the realm signing key. Require archived TLS still valid for this drill.
openssl x509 -in "$DIR/tls.crt" -noout -checkend 3600 >/dev/null || fail ARCHIVED_TLS_EXPIRED_OR_EXPIRING
install -m 0644 "$DIR/tls.crt" "$WORK/tls.crt"
install -m 0644 "$DIR/tls.key" "$WORK/tls.key"
sha256sum "$DIR/public-identity.json" > "$WORK/identity.sha256"
NET="$(docker network create --internal --label com.kairoseth.mobility.restore-lab=true "mobility-restore-$(openssl rand -hex 8)")"
[[ "$(docker network inspect --format '{{.Internal}}' "$NET")" == true ]] || fail RESTORE_NETWORK_NOT_INTERNAL
DB="$(docker run -d --pull never --network "$NET" --network-alias postgres --restart=no --memory 768m --cpus 1 --pids-limit 128 --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=384m --label com.kairoseth.mobility.restore-lab=true --env-file "$WORK/postgres.env" "$PG_IMAGE")"
READY=0
for attempt in $(seq 1 60); do
  if docker exec "$DB" pg_isready -h 127.0.0.1 -U mobilityidentity -d mobilityidentity >/dev/null 2>&1; then READY=1; break; fi
  sleep 2
done
[[ "$READY" == 1 ]] || fail RESTORE_DATABASE_NOT_READY
docker exec -i "$DB" pg_restore -U mobilityidentity -d mobilityidentity --no-owner --no-acl --exit-on-error < "$DIR/identity.dump" >"$WORK/restore.stdout" 2>"$WORK/restore.stderr" || fail RESTORE_DATABASE_FAILED
# Existing realm only: no import, no bootstrap admin, no public port.
KC="$(docker run -d --pull never --network "$NET" --restart=no --memory 2048m --cpus 2 --pids-limit 256 --label com.kairoseth.mobility.restore-lab=true --env-file "$WORK/keycloak.env" \
  --mount "type=bind,src=$WORK/tls.crt,dst=/lab/tls.crt,readonly" \
  --mount "type=bind,src=$WORK/tls.key,dst=/lab/tls.key,readonly" \
  "$KC_IMAGE" start "${FEATURES[@]}" --db=postgres --db-url-host=postgres --db-url-database=mobilityidentity --db-username=mobilityidentity --cache=local --hostname=https://mobility-issuer.kairoseth.com --http-enabled=false --https-certificate-file=/lab/tls.crt --https-certificate-key-file=/lab/tls.key)"
for cid in "$KC" "$DB"; do
  [[ "$(docker inspect --format '{{index .Config.Labels "com.kairoseth.mobility.restore-lab"}}' "$cid")" == true ]] || fail RESTORE_CONTAINER_LABEL
  [[ "$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$cid")" =~ ^(\{\}|null)$ ]] || fail RESTORE_PORT_EXPOSURE
  [[ "$(docker inspect --format '{{.HostConfig.PublishAllPorts}}' "$cid")" == false ]] || fail RESTORE_PUBLISH_ALL
  docker inspect --format '{{json .NetworkSettings.Networks}}' "$cid" | python3 -c 'import json,sys; n=json.load(sys.stdin); assert len(n)==1 and next(iter(n.values()))["NetworkID"]==sys.argv[1]' "$NET"
done
PID="$(docker inspect --format '{{.State.Pid}}' "$KC")"
[[ "$PID" =~ ^[1-9][0-9]*$ ]] || fail RESTORE_NAMESPACE_MISSING
# Enter only the disposable container network namespace, then drop privileges.
# No host network access for the verifier, no token copied outside the verifier.
NS=(sudo -n -k nsenter --target "$PID" --net --)
[[ -z "$("${NS[@]}" ip -4 route show default)" && -z "$("${NS[@]}" ip -6 route show default)" ]] || fail RESTORE_NETWORK_HAS_DEFAULT_ROUTE
echo MOBILITY_RESTORE_NETWORK_ISOLATED
AS_OPERATOR=("${NS[@]}" setpriv --reuid "$(id -u)" --regid "$(id -g)" --clear-groups)
NODE="$(realpath -e "$(command -v node)")"
READY=0
for attempt in $(seq 1 90); do
  [[ "$(docker inspect --format '{{.State.Pid}}' "$KC")" == "$PID" ]] || fail RESTORE_ISSUER_PID_CHANGED
  if "${AS_OPERATOR[@]}" curl -q --noproxy '*' --silent --fail --cacert "$DIR/tls.crt" --connect-timeout 2 --max-time 4 --output /dev/null "https://127.0.0.1:8443/realms/mobility-workload/.well-known/openid-configuration"; then READY=1; break; fi
  sleep 2
done
[[ "$READY" == 1 ]] || fail RESTORE_ISSUER_NOT_READY
# Uses the existing exact subject, audience and signature verifier; public identity must match.
"${AS_OPERATOR[@]}" env -i PATH=/usr/bin:/bin HOME="$HOME" WORK="$DIR" MOBILITY_LAB_PORT=8443 MOBILITY_EXPORT_PUBLIC=1 "$NODE" "$ROOT/scripts/issuer-lab-check.mjs"
sha256sum -c "$WORK/identity.sha256" >/dev/null
echo MOBILITY_RESTORED_REALM_SIGNING_KEYS_MATCH
echo MOBILITY_RESTORED_ISSUER_SIGNATURE_OK
if [[ "$DUAL" == dual || "$DUAL" == enrolled || "$DUAL" == active ]]; then
  [[ "$(docker inspect --format '{{.State.Pid}}' "$KC")" == "$PID" ]] || fail RESTORE_ISSUER_PID_CHANGED
  [[ -z "$("${NS[@]}" ip -4 route show default)" && -z "$("${NS[@]}" ip -6 route show default)" ]] || fail RESTORE_NETWORK_HAS_DEFAULT_ROUTE
  CHECK=restore
  if [[ "$DUAL" == enrolled ]]; then CHECK=restore-enrolled; fi
  if [[ "$DUAL" == active ]]; then CHECK=restore-active; fi
  "${AS_OPERATOR[@]}" env -i PATH=/usr/bin:/bin HOME="$HOME" /usr/bin/python3 "$ROOT/scripts/check-private-connection-realm.py" "$CHECK" "$DIR"
  if [[ "$DUAL" == enrolled || "$DUAL" == active ]]; then
    mkdir -m 700 "$WORK/project-resource" "$WORK/project-proxy"
    PYTHONPATH="$ROOT/scripts" python3 - "$DIR" "$WORK" "$DUAL" <<'PY'
import sys,pathlib
from prepare_connection_resource import project as resource
from prepare_proxy_public_config import project as proxy
d,w=map(pathlib.Path,sys.argv[1:3])
resource(d/"connection",d,w/"project-resource")
active=sys.argv[3]=="active"
proxy(d/"connection",w/"project-proxy","status-web" if active else "status")
if active:
    p=d/"connection-proxy-callback.json"
    assert p.is_file() and not p.is_symlink() and p.stat().st_uid==__import__("os").getuid() and p.stat().st_mode&0o777==0o600 and 0<p.stat().st_size<=4096
    assert p.read_bytes()==(w/"project-proxy/proxy-callback.json").read_bytes()
    print("MOBILITY_RESTORED_ACTIVE_WEB_PROXY_PROJECTION_MATCH")
print("MOBILITY_RESTORED_STATUS_PROJECTION_OK")
PY
    echo MOBILITY_POST_ENROLLMENT_RESTORE_OK
    if [[ "$DUAL" == active ]]; then echo MOBILITY_ACTIVE_OWNER_RESTORE_OK; fi
  fi
  cmp "$DIR/connection-public-identity.json" "$DIR/connection/public-identity.json" || fail CONNECTION_IDENTITY_CHANGED
  echo MOBILITY_DUAL_REALM_RESTORE_OK
fi
docker rm -f -v "$KC" >/dev/null; KC=""
docker rm -f -v "$DB" >/dev/null; DB=""
docker network rm "$NET" >/dev/null; NET=""
echo MOBILITY_RESTORE_LAB_CLEANED
echo MOBILITY_FULL_IDENTITY_RESTORE_OK
echo NO_LIVE_DB_OR_GOOGLE_CHANGES
