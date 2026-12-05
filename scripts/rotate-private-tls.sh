#!/usr/bin/env bash
# Explicitly rotate only the dedicated local issuer TLS certificate. Never touch realm keys.
set -Eeuo pipefail
umask 077
MODE="${1:-}"
[[ "$(id -u)" != 0 && "$#" == 1 && "$(node --version)" == v22.16.0 ]] || { echo OPERATOR_NODE22_REQUIRED; exit 1; }
case "$MODE" in
  apply) [[ "${GITHUB_ACTIONS:-}" != true ]] || exit 1;;
  lab) [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1;;
  *) echo INVALID_MODE; exit 1;;
esac
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MOBILITY_IDENTITY_DIR="$HOME/.mobility-identity-staging"
DIR="$MOBILITY_IDENTITY_DIR"
PROJECT=mobility-identity-staging
UNIT=mobility-crm-health.service
TRUST=/etc/mobility-runtime/credentials/tls.crt
COMPOSE=(docker compose --project-name "$PROJECT" --file "$ROOT/deploy/identity/compose.yml")
fail(){ echo "$1" >&2; exit 1; }
[[ -d "$DIR" && ! -L "$DIR" && "$(stat -c '%u:%a' "$DIR")" == "$(id -u):700" ]] || fail PRIVATE_DIR_MISMATCH
for name in tls.crt tls.key public-identity.json; do
  [[ -f "$DIR/$name" && ! -L "$DIR/$name" && "$(stat -c '%u' "$DIR/$name")" == "$(id -u)" ]] || fail PRIVATE_FILE_MISMATCH
done
exec 9>"$DIR/.tls-rotation.lock"
flock -n 9 || fail TLS_ROTATION_ALREADY_RUNNING
KC="$("${COMPOSE[@]}" ps -q keycloak)"
DB="$("${COMPOSE[@]}" ps -q postgres)"
[[ -n "$KC" && -n "$DB" && "$KC" != "$DB" ]] || fail IDENTITY_CONTAINERS_MISSING
KC="$(docker inspect --format '{{.Id}}' "$KC")"
DB="$(docker inspect --format '{{.Id}}' "$DB")"
for pair in "$KC:keycloak" "$DB:postgres"; do
  cid="${pair%:*}"; name="${pair##*:}"
  [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$cid")" == "$PROJECT" ]] || fail PROJECT_MISMATCH
  [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$cid")" == "$name" ]] || fail SERVICE_MISMATCH
  [[ "$(docker inspect --format '{{.State.Running}}' "$cid")" == true ]] || fail CONTAINER_NOT_RUNNING
  expected=no; [[ "$MODE" != apply ]] || expected=unless-stopped
  [[ "$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$cid")" == "$expected" ]] || fail RESTART_POLICY_MISMATCH
done
[[ "$(docker port "$KC" 8443/tcp)" == "127.0.0.1:18446" ]] || fail ISSUER_BINDING_MISMATCH
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$DB")" == healthy ]] || fail DATABASE_NOT_HEALTHY
[[ "$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$DB")" =~ ^(\{\}|null)$ ]] || fail DATABASE_PORT_EXPOSURE
[[ "$(docker inspect --format '{{.HostConfig.PublishAllPorts}}' "$DB")" == false ]] || fail DATABASE_PUBLISH_ALL
# Verify actual TLS mount sources before modifying files.
docker inspect --format '{{json .Mounts}}' "$KC" | python3 -c '
import json,sys,os
m=json.load(sys.stdin)
for name in ("tls.crt","tls.key"):
    a=[x for x in m if x["Destination"]=="/lab/"+name]
    assert len(a)==1 and a[0]["Type"]=="bind" and a[0]["RW"] is False
    assert a[0]["Source"]==os.path.join(sys.argv[1],name)
' "$DIR"
fingerprint(){ openssl x509 -in "$1" -noout -fingerprint -sha256; }
probe(){ curl -q --noproxy '*' --silent --fail --cacert "$1" --connect-timeout 2 --max-time 5 --output /dev/null "https://127.0.0.1:18446/realms/mobility-workload/.well-known/openid-configuration"; }
key_matches(){
  [[ "$(openssl x509 -in "$1" -pubkey -noout | openssl pkey -pubin -outform DER | sha256sum)" == "$(openssl pkey -in "$2" -pubout -outform DER | sha256sum)" ]]
}
valid_inv(){ [[ "$1" =~ ^[0-9a-f]{32}$ && "$1" != 00000000000000000000000000000000 ]]; }
prop(){ sudo systemctl show "$UNIT" --property="$1" --value; }
wait_health(){
  local inv
  for attempt in $(seq 1 90); do
    inv="$(prop InvocationID)"
    if valid_inv "$inv" && [[ "$inv" != "$FIRST" && "$(prop ActiveState)" == active ]] && sudo journalctl "_SYSTEMD_INVOCATION_ID=$inv" --no-pager -o cat | grep -Fx MOBILITY_RUNTIME_HEALTH_OK >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}
if [[ "$MODE" == apply ]]; then
  if [[ "${MOBILITY_TLS_UNATTENDED:-}" == 1 ]]; then
    # Never rely on a cached interactive sudo ticket in a maintenance job.
    sudo(){ command sudo -n -k "$@"; }
    sudo true || fail NONINTERACTIVE_SUDO_UNAVAILABLE
  else
    sudo -v
  fi
  [[ "$(prop User)" == mobility-runtime && "$(prop UnitFileState)" == enabled && "$(prop ActiveState)" == active && "$(prop FragmentPath)" == "/etc/systemd/system/$UNIT" ]] || fail RUNTIME_UNIT_MISMATCH
  FIRST="$(prop InvocationID)"
  valid_inv "$FIRST" || fail INITIAL_INVOCATION_MISSING
  sudo journalctl "_SYSTEMD_INVOCATION_ID=$FIRST" --no-pager -o cat | grep -Fx MOBILITY_RUNTIME_HEALTH_OK >/dev/null || fail INITIAL_HEALTH_MISSING
  sudo test -f "$TRUST" && ! sudo test -L "$TRUST" || fail RUNTIME_TRUST_MISSING
  [[ "$(sudo stat -c '%U:%a' "$TRUST")" == mobility-runtime:400 ]] || fail RUNTIME_TRUST_PERMISSIONS
  [[ "$(fingerprint "$DIR/tls.crt")" == "$(sudo openssl x509 -in "$TRUST" -noout -fingerprint -sha256)" ]] || fail RUNTIME_TRUST_MISMATCH
fi
key_matches "$DIR/tls.crt" "$DIR/tls.key" || fail ORIGINAL_KEY_MISMATCH
probe "$DIR/tls.crt" || fail INITIAL_TLS_UNAVAILABLE
# Staging rollover requires the current identity to be healthy; expired-cert repair is separate.
openssl x509 -in "$DIR/tls.crt" -noout -checkend 3600 >/dev/null || fail ORIGINAL_CERT_TOO_CLOSE_TO_EXPIRY
bash "$ROOT/scripts/identity-private.sh" check
BACKUP="$(mktemp -d "$DIR/.tls-rollover.XXXXXXXX")"
MUTATED=0
SUCCESS=0
restore(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ "$SUCCESS" == 1 ]]; then rm -rf -- "$BACKUP"; exit "$rc"; fi
  if [[ "$MUTATED" == 0 ]]; then rm -rf -- "$BACKUP"; exit "$rc"; fi
  set +e
  echo MOBILITY_TLS_ROLLBACK_STARTED >&2
  local ok=1
  if [[ "$MODE" == apply ]]; then sudo systemctl stop "$UNIT" || ok=0; fi
  docker stop --time 20 "$KC" >/dev/null || ok=0
  if [[ "$(docker inspect --format '{{.State.Running}}' "$KC")" != false ]]; then ok=0; fi
  if [[ "$ok" == 1 ]]; then
    cat "$BACKUP/old.crt" > "$DIR/tls.crt" || ok=0
    cat "$BACKUP/old.key" > "$DIR/tls.key" || ok=0
    if [[ "$MODE" == apply ]]; then sudo install -o mobility-runtime -g mobility-runtime -m 0400 "$BACKUP/old.crt" "$TRUST" || ok=0; fi
  fi
  docker start "$KC" >/dev/null || ok=0
  if [[ "$ok" == 1 ]]; then bash "$ROOT/scripts/identity-private.sh" check || ok=0; fi
  if [[ "$MODE" == apply ]]; then sudo systemctl start "$UNIT" || ok=0; if [[ "$ok" == 1 ]]; then wait_health || ok=0; fi; fi
  if [[ "$ok" == 1 ]]; then
    echo MOBILITY_TLS_ROLLBACK_VERIFIED >&2
    rm -rf -- "$BACKUP"
  else
    echo MOBILITY_TLS_MANUAL_RECOVERY_REQUIRED >&2
    printf 'Private recovery directory: %s\n' "$BACKUP" >&2
  fi
  exit 1
}
trap restore EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cp "$DIR/tls.crt" "$BACKUP/old.crt"
cp "$DIR/tls.key" "$BACKUP/old.key"
chmod 600 "$BACKUP/old.crt" "$BACKUP/old.key"
sha256sum "$DIR/public-identity.json" > "$BACKUP/identity.sha256"
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" -keyout "$BACKUP/new.key" -out "$BACKUP/new.crt" >/dev/null 2>&1
key_matches "$BACKUP/new.crt" "$BACKUP/new.key" || fail NEW_KEY_MISMATCH
openssl x509 -in "$BACKUP/new.crt" -noout -checkend 2505600 >/dev/null || fail NEW_CERT_LIFETIME_INVALID
[[ "$(fingerprint "$BACKUP/new.crt")" != "$(fingerprint "$BACKUP/old.crt")" ]] || fail TLS_CERT_NOT_ROTATED
echo MOBILITY_TLS_PREFLIGHT_OK
MUTATED=1
if [[ "$MODE" == apply ]]; then sudo systemctl stop "$UNIT"; fi
docker stop --time 20 "$KC" >/dev/null
[[ "$(docker inspect --format '{{.State.Running}}' "$KC")" == false ]] || fail ISSUER_NOT_STOPPED
# Keep existing file inodes, ownership and permissions for single-file Docker bind mounts.
cat "$BACKUP/new.crt" > "$DIR/tls.crt"
cat "$BACKUP/new.key" > "$DIR/tls.key"
if [[ "$MODE" == apply ]]; then sudo install -o mobility-runtime -g mobility-runtime -m 0400 "$BACKUP/new.crt" "$TRUST"; fi
docker start "$KC" >/dev/null
bash "$ROOT/scripts/identity-private.sh" check
sha256sum -c "$BACKUP/identity.sha256" >/dev/null
probe "$DIR/tls.crt" || fail NEW_TLS_UNAVAILABLE
if probe "$BACKUP/old.crt"; then fail OLD_TLS_TRUST_UNEXPECTEDLY_ACCEPTED; else
  # Only certificate verification failure (curl code 60) counts as rejection.
  rc=$?
  [[ "$rc" == 60 ]] || fail OLD_TLS_NEGATIVE_TEST_INCONCLUSIVE
fi
echo MOBILITY_TLS_NEW_TRUST_OK
echo MOBILITY_TLS_OLD_TRUST_REJECTED
echo MOBILITY_REALM_SIGNING_IDENTITY_UNCHANGED
if [[ "$MODE" == apply ]]; then
  sudo systemctl start "$UNIT"
  wait_health || fail RUNTIME_AFTER_TLS_ROTATION_UNHEALTHY
  [[ "$(prop UnitFileState)" == enabled ]] || fail RUNTIME_ENABLEMENT_CHANGED
  echo MOBILITY_TLS_LIVE_CRM_HEALTH_OK
fi
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$DB")" == healthy ]] || fail DATABASE_NOT_HEALTHY_AFTER_ROTATION
for cid in "$KC" "$DB"; do
  [[ "$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$cid")" == "$expected" ]] || fail RESTART_POLICY_CHANGED
done
echo MOBILITY_TLS_ROTATION_OK
openssl x509 -in "$DIR/tls.crt" -noout -enddate
echo NO_GOOGLE_WIF_CHANGES
SUCCESS=1
