#!/usr/bin/env bash
# Owner-operated aggregate-only activation. Run only after exact release CI and explicit approval.
set -Eeuo pipefail
set +x
umask 077
fail(){ echo "$1" >&2; exit 1; }
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "$#" == 1 && "$1" == apply ]] || fail OPERATOR_APPLY_REQUIRED
[[ "${GITHUB_ACTIONS:-}" != true ]] || fail LIVE_APPLY_FORBIDDEN_IN_CI
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="/opt/mobility-runtime/node/bin:$PATH"
[[ "$(node --version)" == v22.16.0 && "$(command -v node)" == /opt/mobility-runtime/node/bin/node ]] || fail NODE22_REQUIRED
[[ -d "$ROOT/node_modules" && -f "$ROOT/package-lock.json" ]] || fail DEPENDENCIES_NOT_PREPARED
sudo -n -k true || fail NONINTERACTIVE_SUDO_REQUIRED
exec 9>"$HOME/.mobility-identity-staging/.tls-rotation.lock"
flock -n 9 || fail TLS_MAINTENANCE_BUSY
exec 8>"$HOME/.mobility-owner-pilot/.reactivation.lock"
flock -n 8 || fail OWNER_MAINTENANCE_BUSY
WORK="$(mktemp -d "$HOME/.mobility-dashboard-install.XXXXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
mkdir -m 700 "$WORK/resource" "$WORK/proxy"
python3 "$ROOT/scripts/prepare_connection_resource.py" "$WORK/resource"
python3 "$ROOT/scripts/prepare_proxy_public_config.py" "$WORK/proxy"
sudo -n cmp -s "$WORK/resource/resource.json" /etc/mobility-connection/resource.json || fail STATUS_RESOURCE_MISMATCH
sudo -n cmp -s "$WORK/resource/issuer-trust.pem" /etc/mobility-connection/issuer-trust.pem || fail TRUST_MISMATCH
sudo -n cmp -s "$WORK/proxy/proxy-callback.json" /etc/mobility-connection/proxy-callback.json || fail CALLBACK_MISMATCH
STATUS="$(python3 "$HOME/.mobility-owner-pilot/owner.py" status)"
grep -Fxq OWNER_ENABLED=True <<<"$STATUS"
grep -Fxq TOTP_CONFIGURED=True <<<"$STATUS"
grep -Fxq REQUIRED_ACTIONS=0 <<<"$STATUS"
python3 "$ROOT/scripts/check-private-gateway.py"
python3 "$ROOT/scripts/check-private-proxy.py"
sudo -n bash -s -- "$ROOT" <<'ROOT_APPLY'
set -Eeuo pipefail
set +x
umask 077
ROOT="$1"
APP=/opt/mobility-dashboard/app
NODE=/opt/mobility-runtime/node/bin/node
BASE=/etc/mobility-connection
MARKER="$BASE/dashboard.enabled"
GATEWAY=mobility-connection-gateway.service
PROXY=mobility-connection-proxy.service
SOCKET=mobility-crm-dashboard.socket
WORKER=mobility-crm-dashboard.service
DROP="/etc/systemd/system/$GATEWAY.d"
SOCK=/run/mobility-crm-dashboard.sock
fail(){ echo "$1" >&2; exit 1; }
for unit in "$GATEWAY" "$PROXY" mobility-caddy-bridge.socket mobility-crm-health.service; do
  systemctl is-active --quiet "$unit"
  [[ "$(systemctl is-enabled "$unit")" == enabled ]] || fail BASELINE_BOOT_NOT_ENABLED
done
[[ "$(systemctl show "$GATEWAY" -p FragmentPath --value)" == "/etc/systemd/system/$GATEWAY" && -z "$(systemctl show "$GATEWAY" -p DropInPaths --value)" ]] || fail GATEWAY_UNIT_MISMATCH
cmp -s "$ROOT/deploy/runtime/$GATEWAY" "/etc/systemd/system/$GATEWAY" || fail GATEWAY_UNIT_MISMATCH
for p in /opt/mobility-dashboard "$MARKER" "$DROP" "$SOCK" "/etc/systemd/system/$SOCKET" "/etc/systemd/system/$WORKER"; do
  [[ ! -e "$p" && ! -L "$p" ]] || fail DASHBOARD_PATH_ALREADY_EXISTS
done
for unit in "$SOCKET" "$WORKER"; do
  [[ "$(systemctl show "$unit" -p LoadState --value)" == not-found ]] || fail DASHBOARD_UNIT_ALREADY_EXISTS
done
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 1048576 ]] || fail DASHBOARD_MEMORY_HEADROOM
for p in /opt /etc; do
  df -Pk "$p" | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail DASHBOARD_DISK_HEADROOM
done
runuser -u mobility-runtime -- test -r /etc/mobility-runtime/credentials/client.json
if runuser -u mobility-connection -- test -r /etc/mobility-runtime/credentials/client.json; then fail GATEWAY_WORKLOAD_CREDENTIAL_EXPOSURE; fi
if runuser -u mobility-runtime -- test -r "$BASE/resource.json"; then fail WORKER_OAUTH_CREDENTIAL_EXPOSURE; fi
wait_ready(){
  local unit="$1" marker="$2" invocation
  invocation="$(systemctl show "$unit" -p InvocationID --value)"
  [[ "$invocation" =~ ^[a-f0-9]{32}$ ]] || return 1
  for i in $(seq 1 40); do
    [[ "$(systemctl show "$unit" -p InvocationID --value)" == "$invocation" ]] || return 1
    if journalctl "_SYSTEMD_INVOCATION_ID=$invocation" --no-pager -o cat | grep -Fx "$marker" >/dev/null; then
      systemctl is-active --quiet "$unit"; return $?
    fi
    sleep 1
  done
  return 1
}
restore_gateway(){
  systemctl restart "$GATEWAY" &&
    wait_ready "$GATEWAY" MOBILITY_CONNECTION_STATUS_LISTENER_READY &&
    systemctl start "$PROXY" &&
    wait_ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY &&
    python3 "$ROOT/scripts/check-private-gateway.py" &&
    python3 "$ROOT/scripts/check-private-proxy.py"
}
changed=0
gateway_changed=0
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ "$rc" != 0 && "$changed" == 1 ]]; then
    echo MOBILITY_DASHBOARD_ROLLBACK
    rm -f -- "$MARKER" "$DROP/90-dashboard.conf"
    if [[ "$gateway_changed" == 1 ]]; then
      systemctl daemon-reload && restore_gateway || echo MOBILITY_STATUS_ROLLBACK_REQUIRES_REVIEW >&2
    fi
    systemctl disable --now "$SOCKET" || true
    systemctl stop "$WORKER" || true
    # Leave only the new staged files for inspection; no automatic deletion of release files.
    echo MOBILITY_DASHBOARD_STAGED_FILES_RETAINED
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
changed=1
install -d -o root -g root -m 0755 /opt/mobility-dashboard "$APP"
for path in src node_modules package.json; do
  cp -a --no-preserve=ownership "$ROOT/$path" "$APP/"
done
chown -hR root:root /opt/mobility-dashboard
chmod -R go-w /opt/mobility-dashboard
chmod -R a+rX /opt/mobility-dashboard
for user in mobility-runtime mobility-connection; do
  if runuser -u "$user" -- test -w "$APP/src/runtime"; then fail RELEASE_WRITABLE; fi
done
install -o root -g root -m 0644 "$ROOT/deploy/runtime/$SOCKET" "/etc/systemd/system/$SOCKET"
install -o root -g root -m 0644 "$ROOT/deploy/runtime/$WORKER" "/etc/systemd/system/$WORKER"
systemd-analyze verify "/etc/systemd/system/$SOCKET" "/etc/systemd/system/$WORKER"
systemctl daemon-reload
systemctl start "$SOCKET"
[[ -S "$SOCK" && ! -L "$SOCK" && "$(stat -c '%U:%G:%a' "$SOCK")" == mobility-connection:root:600 ]] || fail DASHBOARD_SOCKET_CUSTODY
runuser -u mobility-connection -- test -w "$SOCK"
for user in mobility-proxy mobility-runtime nobody; do
  if runuser -u "$user" -- test -w "$SOCK"; then fail DASHBOARD_SOCKET_UNAUTHORIZED_ACCESS; fi
done
# One authorized real aggregate read; only the success marker is emitted.
runuser -u mobility-connection -- "$NODE" --experimental-strip-types --input-type=module -e '
import {readDashboardSocket} from "file:///opt/mobility-dashboard/app/src/crm/dashboard-ipc.ts";
try{await readDashboardSocket();console.log("MOBILITY_LIVE_AGGREGATE_IPC_OK");}catch{console.error("MOBILITY_LIVE_AGGREGATE_IPC_FAILED");process.exitCode=1;}'
install -d -o root -g root -m 0755 "$DROP"
cat > "$DROP/90-dashboard.conf" <<'UNIT'
[Service]
WorkingDirectory=/opt/mobility-dashboard/app
ExecStart=
ExecStart=/opt/mobility-runtime/node/bin/node --experimental-strip-types /opt/mobility-dashboard/app/src/runtime/connection-gateway.ts
UNIT
chmod 0644 "$DROP/90-dashboard.conf"
gateway_changed=1
printf 'dashboard-read\n' > "$MARKER"
chmod 0444 "$MARKER"
systemctl daemon-reload
systemctl restart "$GATEWAY"
wait_ready "$GATEWAY" MOBILITY_CONNECTION_DASHBOARD_LISTENER_READY || fail GATEWAY_DASHBOARD_NOT_READY
systemctl start "$PROXY"
wait_ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY || fail PROXY_NOT_READY
python3 "$ROOT/scripts/check-private-gateway.py"
python3 "$ROOT/scripts/check-private-proxy.py"
URL=https://mobility.kairoseth.com
[[ "$(curl -q --noproxy '*' -sS --max-time 15 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$URL/mcp")" == 401 ]] || fail PUBLIC_MCP_BOUNDARY
for path in /admin /api /realms/master/.well-known/openid-configuration /realms/mobility-connection/account /realms/mobility-connection/protocol/openid-connect/token/introspect; do
  [[ "$(curl -q --noproxy '*' -sS --max-time 15 -o /dev/null -w '%{http_code}' "$URL$path")" == 404 ]] || fail PUBLIC_ROUTE_BOUNDARY
done
systemctl enable "$SOCKET"
for unit in "$GATEWAY" "$PROXY" "$SOCKET" mobility-caddy-bridge.socket mobility-crm-health.service; do
  systemctl is-active --quiet "$unit"
  [[ "$(systemctl is-enabled "$unit")" == enabled ]] || fail BOOT_PERSISTENCE_MISMATCH
done
changed=0
echo MOBILITY_REMOTE_DASHBOARD_DEPLOYED
echo NO_RECORD_READ_TOOLS_OR_WRITES
ROOT_APPLY
