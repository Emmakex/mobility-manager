#!/usr/bin/env bash
# Owner-operated installation. Fresh certificate required; first unit run must be a no-op.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" != 0 && "$#" == 0 ]] || { echo OPERATOR_REQUIRED; exit 1; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OP="$(id -un)"
[[ "$OP" =~ ^[a-z_][a-z0-9_-]{0,30}$ && "$OP" != mobility-runtime ]] || exit 1
[[ "$(getent passwd "$OP" | cut -d: -f6)" == "$HOME" ]] || exit 1
CERT="$HOME/.mobility-identity-staging/tls.crt"
[[ -f "$CERT" && ! -L "$CERT" ]] || exit 1
openssl x509 -in "$CERT" -noout -checkend 864000 >/dev/null || { echo INSTALL_REQUIRES_FRESH_CERTIFICATE; exit 1; }
[[ "$(/opt/mobility-runtime/node/bin/node --version)" == v22.16.0 ]] || exit 1
# Do not create a NOPASSWD rule. Stop if the existing operator cannot use noninteractive sudo.
sudo -n -k true || { echo NONINTERACTIVE_SUDO_UNAVAILABLE; exit 1; }
sudo bash -s -- "$ROOT" "$OP" <<'ROOT_INSTALL'
set -Eeuo pipefail
umask 077
SRC="$1"; OP="$2"
BASE=/opt/mobility-maintenance
SERVICE="mobility-tls-renewal@$OP.service"
TIMER="mobility-tls-renewal@$OP.timer"
fail(){ echo "$1" >&2; exit 1; }
for p in "$BASE" /etc/systemd/system/mobility-tls-renewal@.service /etc/systemd/system/mobility-tls-renewal@.timer; do
  [[ ! -e "$p" && ! -L "$p" ]] || fail MAINTENANCE_PATH_ALREADY_EXISTS
done
for unit in "$SERVICE" "$TIMER"; do
  [[ "$(systemctl show "$unit" -p LoadState --value)" == not-found ]] || fail MAINTENANCE_UNIT_ALREADY_EXISTS
done
[[ "$(systemctl show mobility-crm-health.service -p User --value)" == mobility-runtime ]] || fail HEALTH_UNIT_MISMATCH
[[ "$(systemctl show mobility-crm-health.service -p UnitFileState --value)" == enabled ]] || fail HEALTH_UNIT_NOT_ENABLED
systemctl is-active --quiet mobility-crm-health.service || fail HEALTH_UNIT_NOT_ACTIVE
install -d -o root -g root -m 0755 "$BASE" "$BASE/scripts" "$BASE/deploy" "$BASE/deploy/identity"
for name in renew-private-tls-if-due.sh rotate-private-tls.sh identity-private.sh issuer-lab-check.mjs check-private-db-port.mjs; do
  install -o root -g root -m 0644 "$SRC/scripts/$name" "$BASE/scripts/$name"
done
for name in compose.yml compose.boot.yml; do
  install -o root -g root -m 0644 "$SRC/deploy/identity/$name" "$BASE/deploy/identity/$name"
done
for ext in service timer; do
  install -o root -g root -m 0644 "$SRC/deploy/runtime/mobility-tls-renewal@.$ext" "/etc/systemd/system/mobility-tls-renewal@.$ext"
done
systemctl daemon-reload
systemd-analyze verify "$SERVICE" "$TIMER"
[[ "$(systemctl show "$SERVICE" -p User --value)" == "$OP" ]] || fail MAINTENANCE_USER_MISMATCH
# First real systemd invocation must run the same daily check, without rotating the fresh cert.
START="$(date --iso-8601=seconds)"
systemctl start "$SERVICE"
[[ "$(systemctl show "$SERVICE" -p Result --value)" == success ]] || fail MAINTENANCE_CHECK_FAILED
[[ "$(systemctl show "$SERVICE" -p ExecMainStatus --value)" == 0 ]] || fail MAINTENANCE_EXIT_FAILED
journalctl -u "$SERVICE" --since "$START" --no-pager -o cat | grep -Fx MOBILITY_TLS_NOT_DUE >/dev/null || fail MAINTENANCE_NOOP_NOT_OBSERVED
echo MOBILITY_TLS_TIMER_INITIAL_CHECK_OK
# Enable only after the actual no-op check succeeded; revert enablement if verification fails.
if ! systemctl enable --now "$TIMER" >/dev/null; then
  systemctl disable --now "$TIMER" >/dev/null || true
  fail MAINTENANCE_TIMER_ENABLE_FAILED
fi
if [[ "$(systemctl is-enabled "$TIMER")" != enabled ]] || ! systemctl is-active --quiet "$TIMER"; then
  systemctl disable --now "$TIMER" >/dev/null || true
  fail MAINTENANCE_TIMER_NOT_ACTIVE
fi
NEXT="$(systemctl show "$TIMER" -p NextElapseUSecRealtime --value)"
if [[ -z "$NEXT" || "$NEXT" == n/a ]]; then
  systemctl disable --now "$TIMER" >/dev/null || true
  fail MAINTENANCE_TIMER_NEXT_RUN_MISSING
fi
echo MOBILITY_TLS_DAILY_TIMER_ENABLED
printf 'NEXT_CHECK=%s\n' "$NEXT"
echo NO_SUDO_POLICY_CHANGES
echo MOBILITY_TLS_AUTOMATION_CONFIGURED
ROOT_INSTALL
