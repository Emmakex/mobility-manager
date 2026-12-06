#!/usr/bin/env bash
# Candidate only. Run after complete CI and owner review. No ingress or account activation.
set -Eeuo pipefail
set +x
umask 077
fail(){ echo "$1" >&2; exit 1; }
[[ "$(id -u)" != 0 && "$#" == 0 && "${GITHUB_ACTIONS:-}" != true ]] || fail OPERATOR_REQUIRED
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE=/opt/mobility-runtime/node/bin/node
IDENTITY="$HOME/.mobility-identity-staging"
[[ "$(command -v node)" == "$NODE" && "$("$NODE" --version)" == v22.16.0 ]] || fail NODE22_REQUIRED
[[ -d "$ROOT/node_modules" && -f "$ROOT/package.json" ]] || fail DEPENDENCIES_NOT_PREPARED
[[ -d "$IDENTITY" && ! -L "$IDENTITY" && "$(stat -c '%u:%a' "$IDENTITY")" == "$(id -u):700" ]] || fail IDENTITY_DIR_INVALID
sudo -n -k true || fail NONINTERACTIVE_SUDO_REQUIRED
exec 9>"$IDENTITY/.tls-rotation.lock"
flock -n 9 || fail TLS_MAINTENANCE_BUSY
python3 "$ROOT/scripts/check-private-connection-realm.py" live
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
mkdir -m 700 "$WORK/public"
python3 "$ROOT/scripts/prepare_proxy_public_config.py" "$WORK/public"
sudo -n bash -s -- "$ROOT" "$WORK/public/proxy-callback.json" "$HOME" "$(id -un)" <<'ROOT_INSTALL'
set -Eeuo pipefail
umask 077
APP="$1"; PUBLIC="$2"; OP_HOME="$3"; OP_USER="$4"
NAME=mobility-proxy
UNIT=mobility-connection-proxy.service
GATEWAY=mobility-connection-gateway.service
HEALTH=mobility-crm-health.service
TIMER="mobility-tls-renewal@$OP_USER.timer"
DIR=/etc/mobility-connection
fail(){ echo "$1" >&2; exit 1; }
for path in /opt/mobility-proxy "$DIR/proxy-callback.json" "/etc/systemd/system/$UNIT"; do
  [[ ! -e "$path" && ! -L "$path" ]] || fail PROXY_PATH_ALREADY_EXISTS
done
if getent passwd "$NAME" >/dev/null || getent group "$NAME" >/dev/null; then fail PROXY_IDENTITY_ALREADY_EXISTS; fi
[[ "$(systemctl show "$UNIT" -p LoadState --value)" == not-found ]] || fail PROXY_UNIT_ALREADY_EXISTS
[[ -z "$(ss -H -ltn 'sport = :18085')" ]] || fail PROXY_PORT_BUSY
[[ "$(ss -H -ltn 'sport = :18083' | awk '{print $4}')" == 127.0.0.1:18083 ]] || fail GATEWAY_BIND_MISMATCH
[[ "$(ss -H -ltn 'sport = :18446' | awk '{print $4}')" == 127.0.0.1:18446 ]] || fail ISSUER_BIND_MISMATCH
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 2097152 ]] || fail PROXY_MEMORY_HEADROOM
for p in /opt /etc; do
  df -Pk "$p" | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail PROXY_DISK_HEADROOM
done
for unit in "$GATEWAY" "$HEALTH" "$TIMER"; do systemctl is-active --quiet "$unit"; done
[[ -d "$DIR" && ! -L "$DIR" && "$(stat -c '%U:%G:%a' "$DIR")" == root:mobility-connection:710 ]] || fail CONNECTION_DIRECTORY_MISMATCH
[[ -f "$DIR/resource.json" && ! -L "$DIR/resource.json" && "$(stat -c '%U:%G:%a' "$DIR/resource.json")" == mobility-connection:mobility-connection:400 ]] || fail RESOURCE_FILE_MISMATCH
[[ -f "$DIR/issuer-trust.pem" && ! -L "$DIR/issuer-trust.pem" && "$(stat -c '%u:%g:%a' "$DIR/issuer-trust.pem")" == 0:0:444 ]] || fail TRUST_FILE_MISMATCH
cmp "$DIR/issuer-trust.pem" "$OP_HOME/.mobility-identity-staging/tls.crt"
[[ -x /usr/sbin/nologin ]] || fail NOLOGIN_UNAVAILABLE
SUCCESS=0
STARTED=0
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ "$SUCCESS" != 1 ]]; then
    if [[ "$STARTED" == 1 ]]; then systemctl stop "$UNIT" || echo PROXY_STOP_REQUIRES_REVIEW >&2; fi
    echo MOBILITY_PROXY_INSTALL_NOT_CERTIFIED >&2
    echo PARTIAL_INSTALL_REQUIRES_REVIEW_NO_AUTOMATIC_RETRY >&2
    exit 1
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$NAME"
[[ "$(id -Gn "$NAME")" == "$NAME" ]] || fail PROXY_UNEXPECTED_GROUPS
install -d -o root -g root -m 0755 /opt/mobility-proxy /opt/mobility-proxy/app
# This proxy uses only built-in Node modules. Copy the reviewed source, not secrets or node_modules.
install -d -o root -g root -m 0755 /opt/mobility-proxy/app/src/runtime /opt/mobility-proxy/app/src/auth
for f in connection-proxy.ts connection-routing.ts private-proxy-runtime.ts; do
  install -o root -g root -m 0644 "$APP/src/runtime/$f" "/opt/mobility-proxy/app/src/runtime/$f"
done
install -o root -g root -m 0644 "$APP/src/auth/authorization-entry.ts" /opt/mobility-proxy/app/src/auth/authorization-entry.ts
printf '{"type":"module","private":true}\n' > /opt/mobility-proxy/app/package.json
chmod 0644 /opt/mobility-proxy/app/package.json
install -o root -g root -m 0444 "$PUBLIC" "$DIR/proxy-callback.json"
# Match the unit's supplementary traversal group without permanently changing group membership.
as_proxy(){ runuser -u "$NAME" -g "$NAME" -G mobility-connection -- "$@"; }
as_proxy test -r "$DIR/proxy-callback.json"
as_proxy test -r "$DIR/issuer-trust.pem"
for p in "$DIR/resource.json" "$OP_HOME/.mobility-connection-staging/private.json" "$OP_HOME/.mobility-identity-staging/config.json" /etc/mobility-runtime/runtime.env /etc/mobility-runtime/credentials/client.json; do
  if as_proxy test -r "$p"; then fail OTHER_CREDENTIAL_READABLE; fi
done
for p in "$DIR" "$DIR/proxy-callback.json" "$DIR/issuer-trust.pem" "$DIR/resource.json" /opt/mobility-proxy/app /opt/mobility-connection/app /var/run/docker.sock; do
  if as_proxy test -w "$p"; then fail PROXY_WRITE_ACCESS_UNEXPECTED; fi
done
echo MOBILITY_PROXY_OS_ISOLATION_OK
install -o root -g root -m 0644 "$APP/deploy/runtime/$UNIT" "/etc/systemd/system/$UNIT"
systemd-analyze verify "/etc/systemd/system/$UNIT"
systemctl daemon-reload
STARTED=1
systemctl start "$UNIT"
INV="$(systemctl show "$UNIT" -p InvocationID --value)"
[[ "$INV" =~ ^[0-9a-f]{32}$ && "$INV" != 00000000000000000000000000000000 ]] || fail PROXY_INVOCATION_INVALID
READY=0
for i in $(seq 1 30); do
  [[ "$(systemctl show "$UNIT" -p InvocationID --value)" == "$INV" ]] || fail PROXY_UNEXPECTED_RESTART
  if journalctl "_SYSTEMD_INVOCATION_ID=$INV" --no-pager -o cat | grep -Fx MOBILITY_PRIVATE_PROXY_LISTENER_READY >/dev/null; then READY=1; break; fi
  sleep 2
done
[[ "$READY" == 1 ]] || fail PROXY_LISTENER_NOT_READY
[[ "$(ss -H -ltn 'sport = :18085' | awk '{print $4}')" == 127.0.0.1:18085 ]] || fail PROXY_BIND_MISMATCH
python3 "$APP/scripts/check-private-proxy.py"
for unit in "$UNIT" "$GATEWAY" "$HEALTH" "$TIMER"; do systemctl is-active --quiet "$unit"; done
[[ "$(systemctl show "$UNIT" -p UnitFileState --value)" == disabled ]] || fail PROXY_BOOT_ENABLEMENT_UNEXPECTED
SUCCESS=1
echo MOBILITY_PRIVATE_PROXY_INSTALLED
echo PROXY_STARTED_NOT_ENABLED
echo NO_PUBLIC_INGRESS
ROOT_INSTALL
