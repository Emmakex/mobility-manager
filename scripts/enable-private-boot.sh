#!/usr/bin/env bash
# Owner-operated boot enablement after certified live recovery.
# No host reboot, container recreation, new resources or global Docker changes.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" != 0 && "$#" == 0 ]] || { echo OPERATOR_REQUIRED; exit 1; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MOBILITY_IDENTITY_DIR="$HOME/.mobility-identity-staging"
PROJECT=mobility-identity-staging
UNIT=mobility-crm-health.service
COMPOSE=(docker compose --project-name "$PROJECT" --file "$ROOT/deploy/identity/compose.yml")
fail(){ echo "$1" >&2; exit 1; }
sudo -v
prop(){ sudo systemctl show "$UNIT" --property="$1" --value; }
policy(){ docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$1"; }
valid_inv(){ [[ "$1" =~ ^[0-9a-f]{32}$ && "$1" != 00000000000000000000000000000000 ]]; }
has_health(){ sudo journalctl "_SYSTEMD_INVOCATION_ID=$1" --no-pager -o cat | grep -Fx MOBILITY_RUNTIME_HEALTH_OK >/dev/null; }
[[ "$(systemctl is-enabled docker.service)" == enabled ]] || fail DOCKER_BOOT_NOT_ENABLED
systemctl is-active --quiet docker.service || fail DOCKER_NOT_ACTIVE
[[ "$(prop FragmentPath)" == "/etc/systemd/system/$UNIT" && "$(prop User)" == mobility-runtime && "$(prop Restart)" == on-failure ]] || fail UNIT_MISMATCH
[[ "$(prop ActiveState)" == active && "$(prop UnitFileState)" == disabled ]] || fail UNIT_NOT_IN_EXPECTED_STAGING_STATE
[[ "$(id -Gn mobility-runtime)" == mobility-runtime ]] || fail RUNTIME_UNEXPECTED_GROUPS
FIRST="$(prop InvocationID)"; valid_inv "$FIRST" && has_health "$FIRST" || fail INITIAL_HEALTH_MISSING
# Certificate is still staging-only. Fail closed if invalid or within 24h of expiry.
CERT="$MOBILITY_IDENTITY_DIR/tls.crt"
[[ -f "$CERT" && ! -L "$CERT" ]] || fail ISSUER_CERT_MISSING
openssl x509 -in "$CERT" -noout -checkend 86400 >/dev/null || fail TLS_RENEWAL_REQUIRED
LOCAL_HASH="$(openssl x509 -in "$CERT" -noout -fingerprint -sha256)"
RUNTIME_HASH="$(sudo openssl x509 -in /etc/mobility-runtime/credentials/tls.crt -noout -fingerprint -sha256)"
[[ "$LOCAL_HASH" == "$RUNTIME_HASH" ]] || fail RUNTIME_TRUST_MISMATCH
KC="$("${COMPOSE[@]}" ps -q keycloak)"
DB="$("${COMPOSE[@]}" ps -q postgres)"
[[ -n "$KC" && -n "$DB" && "$KC" != "$DB" ]] || fail IDENTITY_CONTAINERS_MISSING
KC="$(docker inspect --format '{{.Id}}' "$KC")"
DB="$(docker inspect --format '{{.Id}}' "$DB")"
for pair in "$KC:keycloak" "$DB:postgres"; do
  cid="${pair%:*}"; name="${pair##*:}"
  [[ "$cid" =~ ^[0-9a-f]{64}$ ]] || fail INVALID_CONTAINER_ID
  [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$cid")" == "$PROJECT" ]] || fail PROJECT_MISMATCH
  [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$cid")" == "$name" ]] || fail SERVICE_MISMATCH
  [[ "$(docker inspect --format '{{.State.Running}}' "$cid")" == true ]] || fail CONTAINER_NOT_RUNNING
  [[ "$(policy "$cid")" == no ]] || fail UNEXPECTED_RESTART_POLICY
done
[[ "$(docker port "$KC" 8443/tcp)" == "127.0.0.1:18446" ]] || fail ISSUER_BINDING_MISMATCH
[[ "$(docker inspect --format '{{.State.Health.Status}}' "$DB")" == healthy ]] || fail DATABASE_NOT_HEALTHY
[[ "$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$DB")" =~ ^(\{\}|null)$ ]] || fail DATABASE_PORT_EXPOSURE
[[ "$(docker inspect --format '{{.HostConfig.PublishAllPorts}}' "$DB")" == false ]] || fail DATABASE_PUBLISH_ALL
"${COMPOSE[@]}" --file "$ROOT/deploy/identity/compose.boot.yml" config --quiet
echo MOBILITY_BOOT_PREFLIGHT_OK

# Roll back only the two verified containers' policies and the initially disabled unit.
DB_CHANGED=0
KC_CHANGED=0
UNIT_CHANGED=0
rollback(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ "$rc" != 0 ]]; then
    echo MOBILITY_BOOT_ROLLBACK_REQUIRED >&2
    if [[ "$UNIT_CHANGED" == 1 ]]; then sudo systemctl disable "$UNIT" || echo UNIT_MANUAL_ROLLBACK_REQUIRED >&2; fi
    if [[ "$KC_CHANGED" == 1 ]]; then docker update --restart=no "$KC" >/dev/null || echo ISSUER_MANUAL_ROLLBACK_REQUIRED >&2; fi
    if [[ "$DB_CHANGED" == 1 ]]; then docker update --restart=no "$DB" >/dev/null || echo DATABASE_MANUAL_ROLLBACK_REQUIRED >&2; fi
  fi
  exit "$rc"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
DB_CHANGED=1
docker update --restart=unless-stopped "$DB" >/dev/null
KC_CHANGED=1
docker update --restart=unless-stopped "$KC" >/dev/null
[[ "$(policy "$DB")" == unless-stopped && "$(policy "$KC")" == unless-stopped ]] || fail RESTART_POLICY_NOT_APPLIED
echo MOBILITY_CONTAINER_RESTART_POLICIES_OK
UNIT_CHANGED=1
sudo systemctl enable "$UNIT" >/dev/null
[[ "$(prop UnitFileState)" == enabled ]] || fail UNIT_ENABLEMENT_NOT_APPLIED
echo MOBILITY_SYSTEMD_BOOT_ENABLEMENT_OK
# Fresh real read without rebooting or interrupting the identity containers.
sudo systemctl restart "$UNIT"
HEALTH=0
for attempt in $(seq 1 90); do
  INV="$(prop InvocationID)"
  if valid_inv "$INV" && [[ "$INV" != "$FIRST" && "$(prop ActiveState)" == active ]] && has_health "$INV"; then HEALTH=1; break; fi
  sleep 2
done
[[ "$HEALTH" == 1 ]] || fail POST_ENABLEMENT_HEALTH_NOT_OBSERVED
[[ "$(docker inspect --format '{{.State.Running}}' "$KC")" == true && "$(docker inspect --format '{{.State.Health.Status}}' "$DB")" == healthy ]] || fail FINAL_IDENTITY_HEALTH
echo MOBILITY_BOOT_CONFIGURATION_OK
echo MOBILITY_POST_ENABLEMENT_HEALTH_OK
echo NO_HOST_REBOOT_PERFORMED
echo ACTUAL_BOOT_TEST_PENDING
