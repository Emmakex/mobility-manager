#!/usr/bin/env bash
# Explicit owner-run local or STS-only pilot. STS mode requires separate cloud window.
# Account-only mode requires separately authorized cloud account window.
# No token export, CRM writes or permanent service installation.
set -Eeuo pipefail
set +x
umask 077
[[ ( "$#" == 1 && "$1" == --authorize-local-issuer-only ) || ( "$#" == 2 && "$1" == --authorize-sts-only && "$2" =~ ^[0-9]{6,20}$ ) || ( "$#" == 4 && "$1" == --authorize-account-only && "$2" =~ ^[0-9]{6,20}$ && "$3" =~ ^[1-9][0-9]{9}$ && "$4" =~ ^[1-9][0-9]{9}$ ) ]]
# Fresh Cloud Shell handoff avoids accidentally starting during propagation.
# This is an operator timing guard, not cryptographic proof of cloud state.
check_account_window(){
  [[ "$1" == --authorize-account-only ]] || return 0
  local now
  now="$(date +%s)"
  if ! [[ "$now" =~ ^[1-9][0-9]{9}$ ]] ||
     (( $4 - $3 > 180 || $4 - $3 < 120 || now < $3 || $4 - now < 120 )); then
    echo ACCOUNT_WINDOW_TIMING_REJECTED >&2
    return 1
  fi
  echo "ACCOUNT_WINDOW_REMAINING_SECONDS=$(( $4 - now ))"
}
check_account_window "$@"
PROBE=(--issuer-only)
if [[ "$1" == --authorize-sts-only ]]; then
  PROBE=(--sts-only "$2")
elif [[ "$1" == --authorize-account-only ]]; then
  PROBE=(--account-only "$2")
fi
[[ "$(id -un)" == ubuntu && "$HOME" == /home/ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "${GITHUB_ACTIONS:-}" != true ]]
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GUARD=/opt/mobility-writer-pilot-guard
ROLLBACK=mobility-writer-pilot-rollback
ENABLE=mobility-writer-pilot-enable
[[ -d "$ROOT/node_modules" && -x /opt/mobility-runtime/node/bin/node ]]
[[ "$(/opt/mobility-runtime/node/bin/node --version)" == v22.16.0 ]]
# Serialize invocations of this wrapper; do not hold the TLS lock while the
# already-certified transient runtime or the independent guard needs it.
exec 8>"$HOME/.mobility-writer-staging/.local-pilot.lock"
flock -n 8
sudo -v
for unit in "$ROLLBACK.timer" "$ROLLBACK.service" "$ENABLE.service" mobility-writer-denial.service; do
  [[ "$(systemctl show "$unit" -p LoadState --value)" == not-found ]]
done
sudo -n test ! -e "$GUARD"
sudo -n test ! -L "$GUARD"
python3 "$ROOT/scripts/local-writer-pilot-control.py" plan
for unit in mobility-crm-health.service mobility-connection-gateway.service mobility-connection-proxy.service; do
  systemctl is-active --quiet "$unit"
done
check_account_window "$@"
sudo -n mkdir -m 0755 "$GUARD"
for file in local-writer-pilot-control.py writer_client_config.py local-writer-pilot-rollback.sh; do
  sudo -n install -o root -g root -m 0644 "$ROOT/scripts/$file" "$GUARD/$file"
done
armed=0
closed=0
close_guard(){
  sudo -n systemctl start "$ROLLBACK.service" &&
  [[ "$(systemctl show "$ROLLBACK.service" -p Result --value)" == success ]] &&
  [[ "$(systemctl show "$ROLLBACK.service" -p ActiveState --value)" == active ]]
}
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ "$armed" == 1 && "$closed" == 0 ]]; then
    if close_guard; then
      echo WRITER_EMERGENCY_DISABLE_CONFIRMED >&2
    else
      echo WRITER_MANUAL_DISABLE_REQUIRED >&2
    fi
    # Retain guard and timer on failure for operator review. Never re-enable.
    echo WRITER_GUARD_RETAINED >&2
    exit 1
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Arm independent system-manager rollback BEFORE any enable attempt.
# The transient timer is independent of SSH, but does not survive host reboot.
sudo -n systemd-run --unit="$ROLLBACK" --on-active=120s \
  --timer-property=AccuracySec=1s \
  --property=Type=oneshot --property=RemainAfterExit=yes \
  --property=TimeoutStartSec=90s --property=UMask=0077 \
  /bin/bash "$GUARD/local-writer-pilot-rollback.sh"
armed=1
[[ "$(systemctl show "$ROLLBACK.timer" -p ActiveState --value)" == active ]]
[[ "$(systemctl show "$ROLLBACK.timer" -p SubState --value)" == waiting ]]
echo MOBILITY_WRITER_ROLLBACK_ARMED
check_account_window "$@"
# Enable job is itself time-limited, independently of this terminal.
sudo -n systemd-run --unit="$ENABLE" --wait --pipe --collect \
  --uid=ubuntu --setenv=HOME=/home/ubuntu \
  --property=Type=exec --property=RuntimeMaxSec=45s --property=TimeoutStopSec=5s \
  --property=UMask=0077 --property=NoNewPrivileges=yes \
  --property=IPAddressDeny=any --property=IPAddressAllow=127.0.0.1/32 \
  /usr/bin/python3 -E -s -B "$GUARD/local-writer-pilot-control.py" enable
# Exactly one positive probe; account mode requests only the fixed narrow scope.
bash "$ROOT/scripts/check-disabled-writer-runtime.sh" "${PROBE[@]}"
# Normal closure executes the same independently installed guard immediately.
close_guard
echo MOBILITY_WRITER_NORMAL_DISABLE_OK
# Existing negative probe verifies explicit issuer denial after closure.
bash "$ROOT/scripts/check-disabled-writer-runtime.sh"
sudo -n systemctl stop "$ROLLBACK.timer" "$ROLLBACK.service"
sudo -n rm -- "$GUARD/local-writer-pilot-control.py" "$GUARD/writer_client_config.py" "$GUARD/local-writer-pilot-rollback.sh"
sudo -n rmdir "$GUARD"
closed=1
if [[ "$1" == --authorize-local-issuer-only ]]; then
  echo MOBILITY_LOCAL_WRITER_PILOT_OK
  echo NO_GOOGLE_REQUESTS
elif [[ "$1" == --authorize-sts-only ]]; then
  echo MOBILITY_WRITER_STS_LOCAL_CLOSURE_OK
  echo CLOUD_PROVIDER_CLOSURE_REQUIRED
else
  echo MOBILITY_WRITER_ACCOUNT_LOCAL_CLOSURE_OK
  echo CLOUD_ACCOUNT_AND_PROVIDER_CLOSURE_REQUIRED
fi
echo NO_CRM_WRITES
