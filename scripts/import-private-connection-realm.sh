#!/usr/bin/env bash
# Owner-operated, private import only. Never enable the owner or publish a route.
set -Eeuo pipefail
set +x
umask 077
MODE="${1:-}"
[[ "$(id -u)" != 0 && "$#" == 1 && "$(node --version)" == v22.16.0 ]] || exit 1
case "$MODE" in
  apply) [[ "${GITHUB_ACTIONS:-}" != true ]] || exit 1;;
  lab) [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1;;
  *) exit 1;;
esac
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MOBILITY_IDENTITY_DIR="$HOME/.mobility-identity-staging"
export MOBILITY_CONNECTION_DIR="$HOME/.mobility-connection-staging"
DIR="$MOBILITY_IDENTITY_DIR"
PROJECT=mobility-identity-staging
UNIT=mobility-crm-health.service
TIMER="mobility-tls-renewal@$(id -un).timer"
RENEW="mobility-tls-renewal@$(id -un).service"
KC_IMAGE="quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3"
PG_IMAGE="postgres@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73"
BASE=(docker compose --project-name "$PROJECT" --file "$ROOT/deploy/identity/compose.yml" --file "$ROOT/deploy/identity/compose.boot.yml")
COMPOSE=("${BASE[@]}" --file "$ROOT/deploy/identity/compose.connection.yml")
fail(){ echo "$1" >&2; exit 1; }
fingerprint(){ openssl x509 -in "$1" -noout -fingerprint -sha256; }
realm_count(){
  docker exec "$DB" psql -X -At -v ON_ERROR_STOP=1 -U mobilityidentity -d mobilityidentity -c "SELECT count(*) FROM realm WHERE name='$1';"
}
prop(){ sudo systemctl show "$UNIT" -p "$1" --value; }
wait_health(){
  local inv
  for i in $(seq 1 90); do
    inv="$(prop InvocationID)"
    if [[ "$inv" =~ ^[0-9a-f]{32}$ && "$inv" != "$FIRST" && "$inv" != 00000000000000000000000000000000 && "$(prop ActiveState)" == active ]] &&
      sudo journalctl "_SYSTEMD_INVOCATION_ID=$inv" --no-pager -o cat | grep -Fx MOBILITY_RUNTIME_HEALTH_OK >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}
preflight(){
  [[ -d "$DIR" && ! -L "$DIR" && "$(stat -c '%u:%a' "$DIR")" == "$(id -u):700" ]] || fail PRIVATE_IDENTITY_DIR_INVALID
  python3 "$ROOT/scripts/check-private-connection-realm.py" package
  [[ ! -e "$MOBILITY_CONNECTION_DIR/public-identity.json" && ! -L "$MOBILITY_CONNECTION_DIR/public-identity.json" ]] || fail CONNECTION_ALREADY_CHECKED
  [[ ! -e /etc/mobility-connection && ! -L /etc/mobility-connection ]] || fail GATEWAY_ALREADY_PROVISIONED
  [[ -z "$(ss -H -ltn 'sport = :18083')" ]] || fail GATEWAY_PORT_BUSY
  [[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 4194304 ]] || fail MEMORY_HEADROOM_INSUFFICIENT
  df -Pk "$DIR" | awk 'NR==2 {ok=($4-2097152 >= $2/5)} END {exit !ok}' || fail DISK_HEADROOM
  openssl x509 -in "$DIR/tls.crt" -noout -checkend 86400 >/dev/null || fail TLS_RENEWAL_REQUIRED
  KC="$("${BASE[@]}" ps -q keycloak)"
  DB="$("${BASE[@]}" ps -q postgres)"
  [[ "$KC" =~ ^[0-9a-f]{64}$ && "$DB" =~ ^[0-9a-f]{64}$ && "$KC" != "$DB" ]] || fail IDENTITY_CONTAINERS_INVALID
  for pair in "$KC:keycloak" "$DB:postgres"; do
    cid="${pair%:*}"; name="${pair##*:}"
    [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$cid")" == "$PROJECT" &&
      "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$cid")" == "$name" &&
      "$(docker inspect --format '{{.State.Running}}' "$cid")" == true &&
      "$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$cid")" == unless-stopped ]] || fail CONTAINER_MISMATCH
  done
  [[ "$(docker inspect --format '{{.Config.Image}}' "$KC")" == "$KC_IMAGE" && "$(docker inspect --format '{{.Config.Image}}' "$DB")" == "$PG_IMAGE" ]] || fail IMAGE_MISMATCH
  [[ "$(docker port "$KC" 8443/tcp)" == 127.0.0.1:18446 && "$(docker inspect --format '{{.State.Health.Status}}' "$DB")" == healthy ]] || fail IDENTITY_HEALTH
  [[ "$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$DB")" =~ ^(\{\}|null)$ && "$(docker inspect --format '{{.HostConfig.PublishAllPorts}}' "$DB")" == false ]] || fail DATABASE_PORT_EXPOSURE
  [[ "$(realm_count mobility-workload)" == 1 && "$(realm_count mobility-connection)" == 0 ]] || fail REALM_ALREADY_EXISTS_OR_MISSING
  bash "$ROOT/scripts/identity-private.sh" check
  if [[ "$MODE" == apply ]]; then
    sudo -n -k true || fail NONINTERACTIVE_SUDO_UNAVAILABLE
    [[ "$(prop User)" == mobility-runtime && "$(prop UnitFileState)" == enabled && "$(prop ActiveState)" == active ]] || fail CRM_UNIT_MISMATCH
    [[ "$(systemctl is-enabled "$TIMER")" == enabled ]] && systemctl is-active --quiet "$TIMER" || fail TIMER_MISMATCH
    [[ "$(fingerprint "$DIR/tls.crt")" == "$(sudo openssl x509 -in /etc/mobility-runtime/credentials/tls.crt -noout -fingerprint -sha256)" ]] || fail CRM_TRUST_MISMATCH
    [[ "$(sudo git hash-object /opt/mobility-maintenance/scripts/renew-private-tls-if-due.sh)" == bd75a06f847a0f5c8536c557716a189b168a10b8 &&
      "$(sudo git hash-object /opt/mobility-maintenance/scripts/rotate-private-tls.sh)" == 958bbdde5114637e808bef15de0985ac0e76ef24 ]] || fail MAINTENANCE_VERSION_MISMATCH
    FIRST="$(prop InvocationID)"
    [[ "$FIRST" =~ ^[0-9a-f]{32}$ && "$FIRST" != 00000000000000000000000000000000 ]] || fail CRM_INVOCATION_MISSING
    sudo journalctl "_SYSTEMD_INVOCATION_ID=$FIRST" --no-pager -o cat | grep -Fx MOBILITY_RUNTIME_HEALTH_OK >/dev/null || fail CRM_HEALTH_EVIDENCE_MISSING
  fi
}
preflight
BEFORE_ID="$(sha256sum "$DIR/public-identity.json")"
BEFORE_TLS="$(sha256sum "$DIR/tls.crt")"
BEFORE_DB="$DB"
# Existing certified backup takes its own lock and checks isolated restore.
# A fresh encrypted pre-change snapshot is mandatory in both modes.
bash "$ROOT/scripts/backup-private-identity.sh" "$MODE"
exec 9>"$DIR/.tls-rotation.lock"
flock -n 9 || fail TLS_MAINTENANCE_BUSY
preflight
[[ "$BEFORE_ID" == "$(sha256sum "$DIR/public-identity.json")" &&
  "$BEFORE_TLS" == "$(sha256sum "$DIR/tls.crt")" && "$BEFORE_DB" == "$DB" ]] || fail SNAPSHOT_BASELINE_CHANGED
# Only mount the reviewed disabled-owner package; parent remains mode 0700.
chmod 644 "$MOBILITY_CONNECTION_DIR/realm.json"
"${COMPOSE[@]}" config --quiet
SUCCESS=0
MUTATED=0
TIMER_STOPPED=0
UNIT_STOPPED=0
rollback(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ "$SUCCESS" == 1 ]]; then exit "$rc"; fi
  set +e
  local ok=1
  if [[ "$MUTATED" == 1 ]]; then
    echo MOBILITY_CONNECTION_IMPORT_ROLLBACK_STARTED >&2
    "${BASE[@]}" up -d --no-deps --force-recreate keycloak || ok=0
    bash "$ROOT/scripts/identity-private.sh" check || ok=0
    [[ "$BEFORE_ID" == "$(sha256sum "$DIR/public-identity.json")" ]] || ok=0
    # Startup import is persisted. Never delete a realm or replace the live database here.
    count="$(realm_count mobility-connection)"
    [[ "$count" == 0 ]] || echo MOBILITY_CONNECTION_REALM_MAY_REMAIN_DISABLED >&2
  fi
  if [[ "$MODE" == apply ]]; then
    if [[ "$UNIT_STOPPED" == 1 ]]; then sudo systemctl start "$UNIT" && wait_health || ok=0; fi
    if [[ "$TIMER_STOPPED" == 1 ]]; then sudo systemctl start "$TIMER" || ok=0; fi
  fi
  if [[ "$ok" == 1 ]]; then echo MOBILITY_WORKLOAD_ROLLBACK_HEALTHY >&2
  else echo MOBILITY_CONNECTION_MANUAL_RECOVERY_REQUIRED >&2; fi
  exit 1
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ "$MODE" == apply ]]; then
  TIMER_STOPPED=1
  sudo systemctl stop "$TIMER"
  [[ "$(systemctl show "$RENEW" -p ActiveState --value)" == inactive ]] || fail TLS_MAINTENANCE_BUSY
  UNIT_STOPPED=1
  sudo systemctl stop "$UNIT"
fi
echo MOBILITY_CONNECTION_IMPORT_PREFLIGHT_OK
MUTATED=1
"${COMPOSE[@]}" up -d --no-deps --force-recreate keycloak
bash "$ROOT/scripts/identity-private.sh" check
[[ "$(realm_count mobility-workload)" == 1 && "$(realm_count mobility-connection)" == 1 ]] || fail REALM_COUNTS_INVALID
[[ "$BEFORE_ID" == "$(sha256sum "$DIR/public-identity.json")" && "$BEFORE_TLS" == "$(sha256sum "$DIR/tls.crt")" ]] || fail WORKLOAD_IDENTITY_OR_TLS_CHANGED
[[ "$BEFORE_DB" == "$("${BASE[@]}" ps -q postgres)" ]] || fail DATABASE_CONTAINER_CHANGED
NEW_KC="$("${COMPOSE[@]}" ps -q keycloak)"
[[ "$(docker port "$NEW_KC" 8443/tcp)" == 127.0.0.1:18446 && "$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$NEW_KC")" == unless-stopped ]] || fail PRIVATE_BINDING_CHANGED
python3 "$ROOT/scripts/check-private-connection-realm.py" live
if [[ "$MODE" == apply ]]; then
  sudo systemctl start "$UNIT"
  wait_health || fail CRM_FRESH_HEALTH_MISSING
  [[ "$(prop UnitFileState)" == enabled ]] || fail CRM_ENABLEMENT_CHANGED
  sudo systemctl start "$TIMER"
  systemctl is-active --quiet "$TIMER"
  [[ "$(systemctl is-enabled "$TIMER")" == enabled ]] || fail TIMER_ENABLEMENT_CHANGED
  echo MOBILITY_LIVE_CRM_HEALTH_PRESERVED
fi
SUCCESS=1
echo MOBILITY_PRIVATE_CONNECTION_REALM_IMPORTED
echo MOBILITY_WORKLOAD_IDENTITY_PRESERVED
echo OWNER_REMAINS_DISABLED
echo NO_PUBLIC_INGRESS
echo NO_GOOGLE_WIF_CHANGES
echo DUAL_REALM_BACKUP_EXTENSION_PENDING
