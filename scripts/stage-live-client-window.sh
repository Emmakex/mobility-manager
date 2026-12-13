#!/usr/bin/env bash
# Stage only, from the exact reviewed release. No services started.
set -Eeuo pipefail
set +x
umask 077
[[ "$#" == 1 && "$1" =~ ^[a-f0-9]{40}$ ]]
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 ]]
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[[ "$(git rev-parse HEAD)" == "$1" ]]
git diff --exit-code --quiet
git diff --cached --exit-code --quiet
exec 8>"$HOME/.mobility-writer-staging/.local-pilot.lock"
flock -n 8
sudo bash -s -- "$ROOT" "$1" <<'STAGE_ROOT'
set -Eeuo pipefail
set +x
umask 077
REPO="$1"
COMMIT="$2"
GUARD=/opt/mobility-writer-pilot-guard
exec 9>/run/lock/mobility-writer-install.lock
flock -n 9
[[ ! -e "$GUARD" && ! -L "$GUARD" ]]
for UNIT in mobility-client-review.service mobility-client-review.socket mobility-client-grid.service mobility-client-grid.socket; do
  [[ "$(systemctl show "$UNIT" -p ActiveState --value)" == inactive ]]
done
for UNIT in mobility-writer-pilot-rollback.timer mobility-writer-pilot-rollback.service mobility-writer-pilot-enable.service; do
  [[ "$(systemctl show "$UNIT" -p LoadState --value)" == not-found ]]
done
for FILE in /etc/mobility-writer/window.json /etc/mobility-writer/live-window-closing /run/mobility-client-review.sock /run/mobility-client-grid.sock; do
  [[ ! -e "$FILE" && ! -L "$FILE" ]]
done
TMP="$(mktemp -d /opt/.mobility-live-guard.XXXXXXXX)"
trap 'rm -rf -- "$TMP"' EXIT
chmod 0755 "$TMP"
for FILE in run_live_client_window.py live_client_window.py close_live_client_window.py local-writer-pilot-control.py writer_client_config.py; do
  install -o root -g root -m 0644 "$REPO/scripts/$FILE" "$TMP/$FILE"
done
for UNIT in mobility-client-review.service mobility-client-review.socket mobility-client-grid.service mobility-client-grid.socket; do
  install -o root -g root -m 0644 "$REPO/deploy/runtime/writer/$UNIT" "$TMP/$UNIT"
done
printf '%s\n' "$COMMIT" > "$TMP/REVISION"
chmod 0644 "$TMP/REVISION"
[[ ! -e "$GUARD" && ! -L "$GUARD" ]]
mv -T -- "$TMP" "$GUARD"
echo MOBILITY_LIVE_LOCAL_CONTROLLER_STAGED
echo NO_WRITER_ACTIVATION
echo NO_IAM_CHANGES
echo NO_CRM_WRITES
STAGE_ROOT
