#!/usr/bin/env bash
# Owner-operated installation. Status-only, local port, no public proxy or boot enablement.
set -Eeuo pipefail
set +x
umask 077
fail(){ echo "$1" >&2; exit 1; }
[[ "$(id -u)" != 0 && "$#" == 1 && "${GITHUB_ACTIONS:-}" != true ]] || fail OPERATOR_REQUIRED
[[ "$1" =~ ^identity\.[A-Za-z0-9]{8}$ ]] || fail BACKUP_NAME_INVALID
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IDENTITY="$HOME/.mobility-identity-staging"
PACKAGE="$HOME/.mobility-connection-staging"
BACKUP="$HOME/.mobility-backups/$1"
NODE=/opt/mobility-runtime/node/bin/node
[[ "$("$NODE" --version)" == v22.16.0 && "$(command -v node)" == "$NODE" ]] || fail NODE22_REQUIRED
[[ -d "$ROOT/node_modules" && -f "$ROOT/package.json" ]] || fail DEPENDENCIES_NOT_PREPARED
for d in "$HOME/.mobility-backups" "$BACKUP" "$IDENTITY" "$PACKAGE"; do
  [[ -d "$d" && ! -L "$d" && "$(stat -c '%u:%a' "$d")" == "$(id -u):700" ]] || fail PRIVATE_DIRECTORY_INVALID
done
for name in identity.tar.gpg SHA256SUMS; do
  [[ -f "$BACKUP/$name" && ! -L "$BACKUP/$name" && "$(stat -c '%u:%a' "$BACKUP/$name")" == "$(id -u):600" ]] || fail BACKUP_FILE_INVALID
done
[[ "$(cat "$BACKUP/SHA256SUMS")" == "$(cd "$BACKUP" && sha256sum identity.tar.gpg)" ]] || fail BACKUP_CHECKSUM_INVALID
[[ -s "$BACKUP/identity.tar.gpg" ]] || fail EMPTY_BACKUP
# This validates a local checksum only. Operator must already have verified the dual archive and off-host copy.
sudo -n -k true || fail NONINTERACTIVE_SUDO_REQUIRED
exec 9>"$IDENTITY/.tls-rotation.lock"
flock -n 9 || fail TLS_MAINTENANCE_BUSY
python3 "$ROOT/scripts/check-private-connection-realm.py" live
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
mkdir -m 700 "$WORK/projected"
python3 "$ROOT/scripts/prepare_connection_resource.py" "$WORK/projected"
sudo -n bash -s -- "$ROOT" "$WORK/projected" "$HOME" "$(id -un)" <<'ROOT_INSTALL'
set -Eeuo pipefail
umask 077
APP="$1"; PRIVATE="$2"; OP_HOME="$3"; OP_USER="$4"
NAME=mobility-connection
UNIT=mobility-connection-gateway.service
HEALTH=mobility-crm-health.service
TIMER="mobility-tls-renewal@$OP_USER.timer"
fail(){ echo "$1" >&2; exit 1; }
for p in /opt/mobility-connection /etc/mobility-connection "/etc/systemd/system/$UNIT"; do
  [[ ! -e "$p" && ! -L "$p" ]] || fail GATEWAY_PATH_ALREADY_EXISTS
done
if getent passwd "$NAME" >/dev/null || getent group "$NAME" >/dev/null; then fail GATEWAY_IDENTITY_ALREADY_EXISTS; fi
[[ "$(systemctl show "$UNIT" -p LoadState --value)" == not-found ]] || fail GATEWAY_UNIT_ALREADY_EXISTS
[[ -z "$(ss -H -ltn 'sport = :18083')" ]] || fail GATEWAY_PORT_BUSY
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 1048576 ]] || fail GATEWAY_MEMORY_HEADROOM
for p in /opt /etc; do
  df -Pk "$p" | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail GATEWAY_DISK_HEADROOM
done
systemctl is-active --quiet "$HEALTH"
systemctl is-active --quiet "$TIMER"
[[ "$(systemctl is-enabled "$TIMER")" == enabled ]] || fail TLS_TIMER_NOT_ENABLED
[[ "$(git hash-object /opt/mobility-maintenance/scripts/renew-private-tls-if-due.sh)" == bd75a06f847a0f5c8536c557716a189b168a10b8 &&
   "$(git hash-object /opt/mobility-maintenance/scripts/rotate-private-tls.sh)" == 958bbdde5114637e808bef15de0985ac0e76ef24 ]] || fail TLS_MAINTENANCE_MISMATCH
cmp "$PRIVATE/issuer-trust.pem" "$OP_HOME/.mobility-identity-staging/tls.crt"
[[ -x /usr/sbin/nologin ]] || fail NOLOGIN_UNAVAILABLE
SUCCESS=0
STARTED=0
STAGE=""
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ -n "$STAGE" && -d "$STAGE" ]]; then rm -rf -- "$STAGE"; fi
  if [[ "$SUCCESS" != 1 ]]; then
    if [[ "$STARTED" == 1 ]]; then systemctl stop "$UNIT" || echo MOBILITY_GATEWAY_STOP_REQUIRES_REVIEW >&2; fi
    echo MOBILITY_GATEWAY_INSTALL_NOT_CERTIFIED >&2
    echo PARTIAL_INSTALL_REQUIRES_REVIEW_NO_AUTOMATIC_RETRY >&2
    exit 1
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$NAME"
[[ "$(id -Gn "$NAME")" == "$NAME" ]] || fail GATEWAY_UNEXPECTED_GROUPS
install -d -o root -g root -m 0755 /opt/mobility-connection /opt/mobility-connection/app
for p in src node_modules; do cp -a --no-preserve=ownership "$APP/$p" /opt/mobility-connection/app/; done
install -o root -g root -m 0644 "$APP/package.json" /opt/mobility-connection/app/package.json
chown -hR root:root /opt/mobility-connection
chmod -R go-w /opt/mobility-connection
chmod -R a+rX /opt/mobility-connection
# Atomic directory publication; TLS timer sees absent or complete trust projection.
STAGE="$(mktemp -d /etc/.mobility-connection-install.XXXXXXXX)"
install -o "$NAME" -g "$NAME" -m 0400 "$PRIVATE/resource.json" "$STAGE/resource.json"
install -o root -g root -m 0444 "$PRIVATE/issuer-trust.pem" "$STAGE/issuer-trust.pem"
chown root:"$NAME" "$STAGE"
chmod 0710 "$STAGE"
mv -T "$STAGE" /etc/mobility-connection
STAGE=""
runuser -u "$NAME" -- test -r /etc/mobility-connection/resource.json
runuser -u "$NAME" -- test -r /etc/mobility-connection/issuer-trust.pem
for p in "$OP_HOME/.mobility-connection-staging/private.json" "$OP_HOME/.mobility-identity-staging/config.json" /etc/mobility-runtime/runtime.env /etc/mobility-runtime/credentials/client.json; do
  if runuser -u "$NAME" -- test -r "$p"; then fail OTHER_CREDENTIAL_READABLE; fi
done
for p in /etc/mobility-connection /etc/mobility-connection/resource.json /etc/mobility-connection/issuer-trust.pem /opt/mobility-connection/app /var/run/docker.sock; do
  if runuser -u "$NAME" -- test -w "$p"; then fail GATEWAY_WRITE_ACCESS_UNEXPECTED; fi
done
echo MOBILITY_GATEWAY_OS_ISOLATION_OK
install -o root -g root -m 0644 "$APP/deploy/runtime/$UNIT" "/etc/systemd/system/$UNIT"
systemd-analyze verify "/etc/systemd/system/$UNIT"
systemctl daemon-reload
STARTED=1
systemctl start "$UNIT"
INV="$(systemctl show "$UNIT" -p InvocationID --value)"
[[ "$INV" =~ ^[0-9a-f]{32}$ && "$INV" != 00000000000000000000000000000000 ]] || fail GATEWAY_INVOCATION_INVALID
READY=0
for i in $(seq 1 30); do
  [[ "$(systemctl show "$UNIT" -p InvocationID --value)" == "$INV" ]] || fail GATEWAY_UNEXPECTED_RESTART
  if journalctl "_SYSTEMD_INVOCATION_ID=$INV" --no-pager -o cat | grep -Fx MOBILITY_CONNECTION_STATUS_LISTENER_READY >/dev/null; then READY=1; break; fi
  sleep 2
done
[[ "$READY" == 1 ]] || fail GATEWAY_LISTENER_NOT_READY
[[ "$(ss -H -ltn 'sport = :18083' | awk '{print $4}')" == 127.0.0.1:18083 ]] || fail GATEWAY_BIND_MISMATCH
python3 "$APP/scripts/check-private-gateway.py"
systemctl is-active --quiet "$UNIT"
systemctl is-active --quiet "$HEALTH"
systemctl is-active --quiet "$TIMER"
[[ "$(systemctl show "$UNIT" -p UnitFileState --value)" == disabled ]] || fail GATEWAY_BOOT_ENABLEMENT_UNEXPECTED
SUCCESS=1
echo MOBILITY_PRIVATE_GATEWAY_INSTALLED
echo GATEWAY_STARTED_NOT_ENABLED
echo OWNER_REMAINS_DISABLED
echo NO_PUBLIC_INGRESS
ROOT_INSTALL
