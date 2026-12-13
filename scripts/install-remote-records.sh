#!/usr/bin/env bash
# Owner-authorized upgrade of the existing aggregate-only deployment.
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
APP=/opt/mobility-records/app
NODE=/opt/mobility-runtime/node/bin/node
BASE=/etc/mobility-connection
MARKER="$BASE/records.enabled"
GATEWAY=mobility-connection-gateway.service
PROXY=mobility-connection-proxy.service
SOCKET=mobility-crm-dashboard.socket
WORKER=mobility-crm-dashboard.service
GD="/etc/systemd/system/$GATEWAY.d"
WD="/etc/systemd/system/$WORKER.d"
SOCK=/run/mobility-crm-dashboard.sock
fail(){ echo "$1" >&2; exit 1; }
for unit in "$GATEWAY" "$PROXY" "$SOCKET" mobility-caddy-bridge.socket mobility-crm-health.service; do
  systemctl is-active --quiet "$unit"
  [[ "$(systemctl is-enabled "$unit")" == enabled ]] || fail BASELINE_BOOT_NOT_ENABLED
done
[[ "$(systemctl show "$GATEWAY" -p DropInPaths --value)" == "$GD/90-dashboard.conf" ]] || fail GATEWAY_BASELINE_MISMATCH
[[ -z "$(systemctl show "$WORKER" -p DropInPaths --value)" ]] || fail WORKER_BASELINE_MISMATCH
for unit in "$GATEWAY" "$PROXY" "$WORKER" "$SOCKET"; do
  [[ "$(systemctl show "$unit" -p FragmentPath --value)" == "/etc/systemd/system/$unit" ]] || fail UNIT_BASELINE_MISMATCH
  cmp -s "$ROOT/deploy/runtime/$unit" "/etc/systemd/system/$unit" || fail UNIT_BASELINE_MISMATCH
done
cmp -s "$GD/90-dashboard.conf" <(printf '%s\n' '[Service]' 'WorkingDirectory=/opt/mobility-dashboard/app' 'ExecStart=' 'ExecStart=/opt/mobility-runtime/node/bin/node --experimental-strip-types /opt/mobility-dashboard/app/src/runtime/connection-gateway.ts') || fail GATEWAY_DROPIN_MISMATCH
[[ ! -L "$BASE/dashboard.enabled" && "$(stat -c '%U:%G:%a' "$BASE/dashboard.enabled")" == root:root:444 ]] || fail DASHBOARD_SWITCH_CUSTODY
cmp -s "$BASE/dashboard.enabled" <(printf 'dashboard-read\n') || fail DASHBOARD_SWITCH_MISMATCH
for p in /opt/mobility-records "$MARKER" "$GD/91-records.conf" "$WD"; do
  [[ ! -e "$p" && ! -L "$p" ]] || fail RECORDS_PATH_ALREADY_EXISTS
done
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 1048576 ]] || fail RECORDS_MEMORY_HEADROOM
for p in /opt /etc; do
  df -Pk "$p" | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail RECORDS_DISK_HEADROOM
done
check_socket(){
  [[ -S "$SOCK" && ! -L "$SOCK" && "$(stat -c '%U:%G:%a' "$SOCK")" == mobility-connection:root:600 ]] || return 1
  runuser -u mobility-connection -- test -w "$SOCK" || return 1
  for user in mobility-proxy mobility-runtime nobody; do
    if runuser -u "$user" -- test -w "$SOCK"; then return 1; fi
  done
}
check_socket || fail SOCKET_CUSTODY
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
probe_dashboard(){
  runuser -u mobility-connection -- "$NODE" --experimental-strip-types --input-type=module -e '
import {readDashboardSocket} from "file:///opt/mobility-dashboard/app/src/crm/dashboard-ipc.ts";
try{await readDashboardSocket();console.log("MOBILITY_DASHBOARD_BASELINE_OK");}catch{process.exitCode=1;}'
}
check_boundary(){
  python3 "$ROOT/scripts/check-private-gateway.py" &&
  python3 "$ROOT/scripts/check-private-proxy.py" || return 1
  local url=https://mobility.kairoseth.com
  [[ "$(curl -q --noproxy '*' -sS --max-time 15 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$url/mcp")" == 401 ]] || return 1
  for path in /admin /api /realms/master/.well-known/openid-configuration /realms/mobility-connection/account /realms/mobility-connection/protocol/openid-connect/token/introspect; do
    [[ "$(curl -q --noproxy '*' -sS --max-time 15 -o /dev/null -w '%{http_code}' "$url$path")" == 404 ]] || return 1
  done
}
probe_dashboard
changed=0
cleanup(){
  local rc=$?
  trap - EXIT INT TERM
  if [[ "$rc" != 0 && "$changed" == 1 ]]; then
    echo MOBILITY_RECORDS_ROLLBACK
    if systemctl stop "$PROXY" "$GATEWAY" &&
      systemctl stop "$SOCKET" "$WORKER" &&
      rm -f -- "$MARKER" "$GD/91-records.conf" "$WD/91-records.conf" &&
      systemctl daemon-reload &&
      systemctl start "$SOCKET" &&
      check_socket &&
      probe_dashboard &&
      systemctl start "$GATEWAY" &&
      wait_ready "$GATEWAY" MOBILITY_CONNECTION_DASHBOARD_LISTENER_READY &&
      systemctl start "$PROXY" &&
      wait_ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY &&
      check_boundary; then
      echo MOBILITY_DASHBOARD_ROLLBACK_OK
    else
      echo MOBILITY_DASHBOARD_ROLLBACK_REQUIRES_REVIEW >&2
    fi
    echo MOBILITY_RECORDS_STAGED_FILES_RETAINED
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
install -d -o root -g root -m 0755 /opt/mobility-records "$APP"
for path in src node_modules package.json; do
  cp -a --no-preserve=ownership "$ROOT/$path" "$APP/"
done
chown -hR root:root /opt/mobility-records
chmod -R go-w /opt/mobility-records
chmod -R a+rX /opt/mobility-records
for user in mobility-runtime mobility-connection; do
  if runuser -u "$user" -- test -w "$APP/src/runtime"; then fail RELEASE_WRITABLE; fi
done
changed=1
# Stop remote access during the short worker/gateway profile transition.
systemctl stop "$PROXY" "$GATEWAY"
systemctl stop "$SOCKET" "$WORKER"
install -d -o root -g root -m 0755 "$WD"
cat > "$WD/91-records.conf" <<'UNIT'
[Service]
WorkingDirectory=/opt/mobility-records/app
Environment=MOBILITY_REMOTE_RECORDS=enabled
ExecStart=
ExecStart=/opt/mobility-runtime/node/bin/node --dns-result-order=ipv4first --no-network-family-autoselection --experimental-strip-types /opt/mobility-records/app/src/runtime/crm-dashboard-worker.ts
UNIT
chmod 0644 "$WD/91-records.conf"
systemctl daemon-reload
systemctl start "$SOCKET"
check_socket || fail SOCKET_CUSTODY
# Probe one row at most per list; never print any record or business figures.
runuser -u mobility-connection -- "$NODE" --experimental-strip-types --input-type=module -e '
import {createSocketReader} from "file:///opt/mobility-records/app/src/crm/dashboard-ipc.ts";
try{
  const reader=createSocketReader(),page={offset:0,limit:1};
  await reader.dashboard();await reader.listClients(page);await reader.listOpportunities(page);await reader.listInventory(page);
  console.log("MOBILITY_LIVE_RECORD_IPC_OK");
}catch{console.error("MOBILITY_LIVE_RECORD_IPC_FAILED");process.exitCode=1;}'
cat > "$GD/91-records.conf" <<'UNIT'
[Service]
WorkingDirectory=/opt/mobility-records/app
ExecStart=
ExecStart=/opt/mobility-runtime/node/bin/node --experimental-strip-types /opt/mobility-records/app/src/runtime/connection-gateway.ts
UNIT
chmod 0644 "$GD/91-records.conf"
printf 'records-read\n' > "$MARKER"
chmod 0444 "$MARKER"
systemctl daemon-reload
systemctl start "$GATEWAY"
wait_ready "$GATEWAY" MOBILITY_CONNECTION_RECORDS_LISTENER_READY || fail GATEWAY_RECORDS_NOT_READY
systemctl start "$PROXY"
wait_ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY || fail PROXY_NOT_READY
check_boundary || fail PUBLIC_SECURITY_BOUNDARY
for unit in "$GATEWAY" "$PROXY" "$SOCKET" mobility-caddy-bridge.socket mobility-crm-health.service; do
  systemctl is-active --quiet "$unit"
  [[ "$(systemctl is-enabled "$unit")" == enabled ]] || fail BOOT_PERSISTENCE_MISMATCH
done
changed=0
echo MOBILITY_REMOTE_RECORDS_DEPLOYED
echo NO_WRITES_OR_CONTACT_FIELDS_ENABLED
ROOT_APPLY
