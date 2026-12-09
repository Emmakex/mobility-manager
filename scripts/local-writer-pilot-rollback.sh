#!/usr/bin/env bash
# Independent rollback action. Installed root-owned in the fixed temporary guard directory.
set -Eeuo pipefail
set +x
umask 077
[[ "$(id -u)" == 0 && "$#" == 0 ]]
ROOT=/opt/mobility-writer-pilot-guard
UNIT=mobility-writer-pilot-enable.service
[[ -d "$ROOT" && ! -L "$ROOT" && "$(stat -c '%u:%a' "$ROOT")" == 0:755 ]]
if [[ "$(systemctl show "$UNIT" -p LoadState --value)" != not-found ]]; then
  systemctl stop "$UNIT"
fi
# Stop an enable job before attempting disable; do not require the reader or
# writer configuration to remain identical in order to close the pilot.
runuser -u ubuntu -- env -i HOME=/home/ubuntu PATH=/usr/bin:/bin \
  /usr/bin/python3 -E -s -B "$ROOT/local-writer-pilot-control.py" disable
echo MOBILITY_WRITER_GUARD_DISABLED
