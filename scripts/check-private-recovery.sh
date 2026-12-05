#!/usr/bin/env bash
# Controlled staging interruption: only Mobility's own health service and Keycloak container.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" != 0 && "$#" == 0 ]] || { echo OPERATOR_REQUIRED; exit 1; }
UNIT=mobility-crm-health.service
PROJECT=mobility-identity-staging
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MOBILITY_IDENTITY_DIR="$HOME/.mobility-identity-staging"
COMPOSE=(docker compose --project-name "$PROJECT" --file "$ROOT/deploy/identity/compose.yml")
fail(){ echo "$1" >&2; exit 1; }
sudo -v
prop(){ sudo systemctl show "$UNIT" --property="$1" --value; }
logs(){ sudo journalctl "_SYSTEMD_INVOCATION_ID=$1" --no-pager -o cat; }
valid_inv(){ [[ "$1" =~ ^[0-9a-f]{32}$ && "$1" != 00000000000000000000000000000000 ]]; }
has_health(){ logs "$1" | grep -Fx MOBILITY_RUNTIME_HEALTH_OK >/dev/null; }
wait_health(){
  local previous="$1" inv
  for attempt in $(seq 1 150); do
    inv="$(prop InvocationID)"
    if valid_inv "$inv" && [[ "$inv" != "$previous" && "$(prop ActiveState)" == active ]] && has_health "$inv"; then
      printf '%s\n' "$inv"; return 0
    fi
    sleep 2
  done
  return 1
}
[[ "$(prop FragmentPath)" == "/etc/systemd/system/$UNIT" && "$(prop User)" == mobility-runtime && "$(prop Restart)" == on-failure ]] || fail RUNTIME_UNIT_MISMATCH
[[ "$(prop ActiveState)" == active && "$(prop UnitFileState)" == disabled ]] || fail RUNTIME_NOT_IN_EXPECTED_STAGING_STATE
[[ "$(id -Gn mobility-runtime)" == mobility-runtime ]] || fail RUNTIME_UNEXPECTED_GROUPS
FIRST="$(prop InvocationID)"; valid_inv "$FIRST" && has_health "$FIRST" || fail INITIAL_HEALTH_MISSING
RESTARTS="$(prop NRestarts)"
[[ "$RESTARTS" =~ ^[0-9]+$ ]]
KC="$("${COMPOSE[@]}" ps -q keycloak)"
DB="$("${COMPOSE[@]}" ps -q postgres)"
[[ -n "$KC" && -n "$DB" && "$KC" != "$DB" ]] || fail IDENTITY_CONTAINERS_MISSING
for pair in "$KC:keycloak" "$DB:postgres"; do
  cid="${pair%:*}"; name="${pair##*:}"
  [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$cid")" == "$PROJECT" ]] || fail PROJECT_MISMATCH
  [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$cid")" == "$name" ]] || fail SERVICE_MISMATCH
  [[ "$(docker inspect --format '{{.State.Running}}' "$cid")" == true ]] || fail CONTAINER_NOT_RUNNING
done
[[ "$(docker port "$KC" 8443/tcp)" == "127.0.0.1:18446" ]] || fail ISSUER_BINDING_MISMATCH
echo MOBILITY_RECOVERY_PREFLIGHT_OK

echo "=== SIMULATE HEALTH PROCESS FAILURE ==="
sudo systemctl kill --kill-whom=main --signal=SIGKILL "$UNIT"
SECOND="$(wait_health "$FIRST")" || fail HEALTH_PROCESS_RECOVERY_NOT_OBSERVED
[[ "$(prop NRestarts)" -gt "$RESTARTS" ]] || fail AUTOMATIC_RESTART_NOT_OBSERVED
echo MOBILITY_HEALTH_PROCESS_AUTO_RECOVERY_OK

echo "=== SIMULATE PRIVATE ISSUER OUTAGE ==="
# A new health process must not retain an already-issued Google token.
# Restore issuer on every exit after interruption, even if a check fails.
RESTORE=1
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ "$RESTORE" == 1 ]]; then
    docker start "$KC" >/dev/null || { echo ISSUER_MANUAL_RESTORE_REQUIRED >&2; rc=1; }
    echo MOBILITY_ISSUER_RESTORE_ATTEMPTED
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker stop --time 20 "$KC" >/dev/null
[[ "$(docker inspect --format '{{.State.Running}}' "$KC")" == false ]] || fail ISSUER_STOP_NOT_OBSERVED
sudo systemctl restart "$UNIT"
FAIL_INV="$(prop InvocationID)"
valid_inv "$FAIL_INV" && [[ "$FAIL_INV" != "$SECOND" ]] || fail OUTAGE_INVOCATION_MISSING
DENIED=0
for attempt in $(seq 1 20); do
  if logs "$FAIL_INV" | grep -Fx 'MOBILITY_RUNTIME_HEALTH_FAILED:FEDERATION_SUBJECT_UNAVAILABLE' >/dev/null; then DENIED=1; break; fi
  sleep 2
done
[[ "$DENIED" == 1 ]] || fail OUTAGE_FAIL_CLOSED_NOT_OBSERVED
if has_health "$FAIL_INV"; then fail OUTAGE_HEALTH_UNEXPECTED; fi
echo MOBILITY_ISSUER_OUTAGE_FAIL_CLOSED_OK
docker start "$KC" >/dev/null
RESTORE=0
THIRD="$(wait_health "$FAIL_INV")" || fail ISSUER_RECOVERY_NOT_OBSERVED
[[ "$(prop ActiveState)" == active ]] && has_health "$THIRD" || fail FINAL_HEALTH_MISSING
[[ "$(docker inspect --format '{{.State.Running}}' "$DB")" == true ]] || fail DB_NOT_RUNNING
echo MOBILITY_ISSUER_AUTO_RECOVERY_OK
echo MOBILITY_PRIVATE_RECOVERY_OK
echo BOOT_ENABLEMENT_UNCHANGED
