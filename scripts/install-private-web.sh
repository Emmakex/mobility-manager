#!/usr/bin/env bash
# Candidate only: execute after exact release CI, owner approval and current host preflight.
set -Eeuo pipefail
set +x
umask 077
fail(){ echo "$1" >&2; exit 1; }
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "$#" == 1 && "$1" == apply ]] || fail OPERATOR_APPLY_REQUIRED
[[ "${GITHUB_ACTIONS:-}" != true ]] || fail LIVE_APPLY_FORBIDDEN_IN_CI
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="/opt/mobility-runtime/node/bin:$PATH"
[[ "$(node --version)" == v22.16.0 && -d "$ROOT/node_modules" ]] || fail NODE_DEPENDENCIES_REQUIRED
sudo -n true || fail SUDO_REQUIRED
exec 9>"$HOME/.mobility-identity-staging/.tls-rotation.lock"
flock -n 9 || fail TLS_MAINTENANCE_BUSY
exec 8>"$HOME/.mobility-owner-pilot/.reactivation.lock"
flock -n 8 || fail OWNER_MAINTENANCE_BUSY
WORK="$(mktemp -d "$HOME/.mobility-web-install.XXXXXXXX")"
APPLIED=0
cleanup(){
 local rc=$?
 trap - EXIT INT TERM
 if [[ "$rc" != 0 ]]; then
   # Only delete a client after the host rollback was confirmed (or no runtime was attempted).
   if [[ -f "$WORK/client-receipt.json" ]] && [[ "$APPLIED" == 0 || -f "$WORK/runtime-rolled-back" ]]; then
     python3 "$ROOT/scripts/provision-private-web-client.py" rollback "$WORK" || echo MOBILITY_WEB_CLIENT_ROLLBACK_REQUIRES_REVIEW >&2
   fi
   echo MOBILITY_WEB_INSTALL_NOT_CERTIFIED >&2
   printf 'Private evidence directory: %s\n' "$WORK" >&2
   exit "$rc"
 fi
 # Keep the nonsecret client receipt for controlled future rollback; runtime owns its own secret.
 rm -f -- "$WORK/web.json"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
STATUS="$(python3 "$HOME/.mobility-owner-pilot/owner.py" status)"
grep -Fxq OWNER_ENABLED=True <<<"$STATUS"
grep -Fxq TOTP_CONFIGURED=True <<<"$STATUS"
grep -Fxq REQUIRED_ACTIONS=0 <<<"$STATUS"
python3 "$ROOT/scripts/check-private-gateway.py"
python3 "$ROOT/scripts/check-private-proxy.py"
sudo -n bash -s -- "$ROOT" <<'PREFLIGHT'
set -Eeuo pipefail
ROOT="$1"
for unit in mobility-connection-gateway.service mobility-connection-proxy.service mobility-crm-dashboard.socket mobility-caddy-bridge.socket mobility-crm-health.service; do
 systemctl is-active --quiet "$unit"
done
test -z "$(ss -H -ltn 'sport = :18087')"
test "$(stat -c '%U:%G:%a' /run/mobility-crm-dashboard.sock)" = mobility-connection:root:600
test -S /run/mobility-crm-dashboard.sock
test ! -L /run/mobility-crm-dashboard.sock
test "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 1048576
df -Pk /opt | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}'
if getent passwd mobility-web >/dev/null || getent group mobility-web >/dev/null; then
 echo MOBILITY_WEB_IDENTITY_ALREADY_EXISTS >&2; exit 1
fi
for p in /etc/mobility-web /opt/mobility-web /opt/mobility-web-proxy /etc/systemd/system/mobility-private-web.service /etc/systemd/system/mobility-connection-proxy.service.d/92-web.conf /etc/systemd/system/mobility-crm-dashboard.socket.d/92-web.conf; do
 test ! -e "$p" && test ! -L "$p"
done
test -z "$(systemctl show mobility-connection-proxy.service -p DropInPaths --value)"
test -z "$(systemctl show mobility-crm-dashboard.socket -p DropInPaths --value)"
cmp -s "$ROOT/deploy/edge/mobility.kairoseth.com.caddy" /srv/kairoseth/edge/sites/mobility-demo.caddy
test ! -L /srv/kairoseth/edge/sites/mobility-demo.caddy
test "$(stat -c '%U:%G:%a' /srv/kairoseth/edge/sites/mobility-demo.caddy)" = root:root:644
test "$(stat -c '%U:%G:%a' /etc/mobility-connection/proxy-callback.json)" = root:root:444
python3 - <<'PY'
import json
with open("/etc/mobility-connection/proxy-callback.json") as f: v=json.load(f)
assert v=={"profile":"status","callback":"https://chatgpt.com/connector_platform_oauth_redirect"}
PY
docker exec kairoseth-edge-caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
# Adapt the candidate with the actual installed Caddy binary, without loading it.
docker exec -i kairoseth-edge-caddy caddy adapt --config - --adapter caddyfile < "$ROOT/deploy/edge/mobility-private-web.caddy" 2>/dev/null | python3 "$ROOT/scripts/check-mobility-edge-logging.py" candidate >/dev/null
docker exec kairoseth-edge-caddy caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null | python3 "$ROOT/scripts/check-mobility-edge-logging.py" baseline >/dev/null
echo MOBILITY_SCOPED_LOGGING_PREFLIGHT_OK
echo MOBILITY_WEB_INSTALL_BASELINE_OK
PREFLIGHT
python3 "$ROOT/scripts/provision-private-web-client.py" apply "$WORK"
APPLIED=1
sudo -n bash -s -- "$ROOT" "$WORK" "$(id -u)" "$(id -g)" <<'ROOT_APPLY'
set -Eeuo pipefail
set +x
umask 077
ROOT="$1"; WORK="$2"; OP_UID="$3"; OP_GID="$4"
BASE=/etc/mobility-connection
PROXY=mobility-connection-proxy.service
WEB=mobility-private-web.service
SOCKET=mobility-crm-dashboard.socket
WORKER=mobility-crm-dashboard.service
PD="/etc/systemd/system/$PROXY.d"
SD="/etc/systemd/system/$SOCKET.d"
SITE=/srv/kairoseth/edge/sites/mobility-demo.caddy
EDGE=kairoseth-edge-caddy
SOCK=/run/mobility-crm-dashboard.sock
NODE=/opt/mobility-runtime/node/bin/node
URL=https://mobility.kairoseth.com
CHANGED=0
fail(){ echo "$1" >&2; exit 1; }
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
code(){ curl -q --noproxy '*' -sS --max-time 25 -o /dev/null -w '%{http_code}' "$@"; }
static_hashes(){
 for path in / /clientes /oportunidades /transportes /flota /inventario /finanzas /agenda /revisiones /dashboard.css /transport-calculator.js /transport-quote.js /transport-operation.js /transport-finance.js; do
  curl -q --noproxy '*' -fsS --max-time 20 "$URL$path" | sha256sum
 done
}
boundary(){
 python3 "$ROOT/scripts/check-private-gateway.py" &&
 python3 "$ROOT/scripts/check-private-proxy.py" || return 1
 [[ "$(code -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$URL/mcp")" == 401 ]] || return 1
 for path in /admin /api /realms/master/.well-known/openid-configuration /realms/mobility-connection/account /realms/mobility-connection/protocol/openid-connect/token/introspect; do
  [[ "$(code "$URL$path")" == 404 ]] || return 1
 done
}
reload_edge(){
 docker exec "$EDGE" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 &&
 docker exec "$EDGE" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
}
restore_file(){
 local from="$1" to="$2" temp
 temp="$(mktemp "$(dirname "$to")/.mobility-replace.XXXXXXXX")" || return 1
 if ! cp --preserve=mode,ownership "$from" "$temp" || ! mv -fT "$temp" "$to"; then rm -f "$temp";return 1;fi
}
rollback(){
 local rc=$?
 trap - EXIT INT TERM
 if [[ "$rc" != 0 ]]; then
  if [[ "$CHANGED" == 1 ]]; then
   echo MOBILITY_WEB_RUNTIME_ROLLBACK
   if restore_file "$WORK/caddy.before" "$SITE" && reload_edge &&
    systemctl stop "$PROXY" &&
    systemctl stop "$WEB" &&
    systemctl disable "$WEB" &&
    systemctl stop "$SOCKET" "$WORKER" &&
    restore_file "$WORK/proxy.before" "$BASE/proxy-callback.json" &&
    rm -f "$PD/92-web.conf" "$SD/92-web.conf" "/etc/systemd/system/$WEB" &&
    systemctl daemon-reload && systemctl start "$SOCKET" &&
    [[ "$(stat -c '%U:%G:%a' "$SOCK")" == mobility-connection:root:600 ]] &&
    systemctl start "$PROXY" && wait_ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY &&
    boundary && [[ "$(code "$URL/app")" == 404 ]]; then
      install -o "$OP_UID" -g "$OP_GID" -m 0600 /dev/null "$WORK/runtime-rolled-back"
      echo MOBILITY_WEB_RUNTIME_ROLLBACK_OK
   else
      echo MOBILITY_WEB_RUNTIME_ROLLBACK_REQUIRES_REVIEW >&2
   fi
  else
   install -o "$OP_UID" -g "$OP_GID" -m 0600 /dev/null "$WORK/runtime-rolled-back"
  fi
  echo MOBILITY_WEB_STAGED_FILES_RETAINED
 fi
 exit "$rc"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Private evidence copies; never print config or credentials.
cp -p "$SITE" "$WORK/caddy.before"
cp -p "$BASE/proxy-callback.json" "$WORK/proxy.before"
docker exec "$EDGE" caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null | python3 "$ROOT/scripts/check-mobility-edge-logging.py" baseline > "$WORK/edge-other.before"
static_hashes > "$WORK/static.before"
useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin mobility-web
install -d -o root -g mobility-web -m 0710 /etc/mobility-web
install -o mobility-web -g mobility-web -m 0400 "$WORK/web.json" /etc/mobility-web/web.json
for path in /opt/mobility-web /opt/mobility-web-proxy; do
 install -d -o root -g root -m 0755 "$path/app"
 for f in src node_modules package.json; do cp -a --no-preserve=ownership "$ROOT/$f" "$path/app/"; done
 chown -hR root:root "$path"
 chmod -R go-w "$path"
 chmod -R a+rX "$path"
done
as_web(){ runuser -u mobility-web -g mobility-web -G mobility-connection -- "$@"; }
as_proxy(){ runuser -u mobility-proxy -g mobility-proxy -G mobility-connection -- "$@"; }
as_web test -r /etc/mobility-web/web.json
as_web test -r "$BASE/issuer-trust.pem"
for p in "$BASE/resource.json" /etc/mobility-runtime/runtime.env /etc/mobility-runtime/credentials/client.json; do
 if as_web test -r "$p"; then fail WEB_OTHER_CREDENTIAL_READABLE; fi
done
if as_proxy test -r /etc/mobility-web/web.json || runuser -u mobility-connection -- test -r /etc/mobility-web/web.json || runuser -u mobility-runtime -- test -r /etc/mobility-web/web.json; then fail WEB_CREDENTIAL_EXPOSURE; fi
if as_web test -w /opt/mobility-web/app/src || as_web test -w /var/run/docker.sock; then fail WEB_WRITE_ACCESS_UNEXPECTED; fi
# Stage units before activation. Stop only Mobility proxy/socket during the custody transition.
install -o root -g root -m 0644 "$ROOT/deploy/runtime/$WEB" "/etc/systemd/system/$WEB"
systemd-analyze verify "/etc/systemd/system/$WEB"
install -d -o root -g root -m 0755 "$PD" "$SD"
CHANGED=1
systemctl stop "$PROXY"
systemctl stop "$SOCKET" "$WORKER"
cat > "$SD/92-web.conf" <<'UNIT'
[Socket]
SocketGroup=mobility-web
SocketMode=0660
UNIT
chmod 0644 "$SD/92-web.conf"
cat > "$PD/92-web.conf" <<'UNIT'
[Service]
WorkingDirectory=/opt/mobility-web-proxy/app
ExecStart=
ExecStart=/opt/mobility-runtime/node/bin/node --experimental-strip-types /opt/mobility-web-proxy/app/src/runtime/private-proxy-runtime.ts
UNIT
chmod 0644 "$PD/92-web.conf"
printf '%s\n' '{"profile":"status-web","callback":"https://chatgpt.com/connector_platform_oauth_redirect"}' > "$WORK/proxy.new"
chown root:root "$WORK/proxy.new";chmod 0444 "$WORK/proxy.new"
restore_file "$WORK/proxy.new" "$BASE/proxy-callback.json"
systemctl daemon-reload
systemctl start "$SOCKET"
[[ "$(stat -c '%U:%G:%a' "$SOCK")" == mobility-connection:mobility-web:660 ]] || fail WEB_SOCKET_CUSTODY
as_web test -w "$SOCK"
runuser -u mobility-connection -- test -w "$SOCK"
if as_proxy test -w "$SOCK" || runuser -u mobility-runtime -- test -w "$SOCK" || runuser -u nobody -- test -w "$SOCK"; then fail SOCKET_EXPOSURE; fi
as_web "$NODE" --experimental-strip-types --input-type=module -e '
import {createSocketReader} from "file:///opt/mobility-web/app/src/crm/dashboard-ipc.ts";
const r=createSocketReader(),p={offset:0,limit:1};
try {await r.dashboard();await r.listClients(p);await r.listOpportunities(p);await r.listInventory(p);console.log("MOBILITY_WEB_REAL_READ_IPC_OK");}
catch{process.exitCode=1;}' 
systemctl start "$WEB"
wait_ready "$WEB" MOBILITY_PRIVATE_WEB_LISTENER_READY || fail WEB_NOT_READY
[[ "$(ss -H -ltn 'sport = :18087' | awk '{print $4}')" == 127.0.0.1:18087 ]] || fail WEB_BIND_MISMATCH
systemctl start "$PROXY"
wait_ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY || fail PROXY_NOT_READY
boundary
[[ "$(code -H 'Host: mobility.kairoseth.com' http://127.0.0.1:18086/app)" == 200 ]]
[[ "$(code -H 'Host: mobility.kairoseth.com' http://127.0.0.1:18086/app/clients)" == 401 ]]
# Apply only the reviewed Mobility site replacement; no other edge config.
install -o root -g root -m 0644 "$ROOT/deploy/edge/mobility-private-web.caddy" "$WORK/caddy.new"
restore_file "$WORK/caddy.new" "$SITE"
docker exec "$EDGE" caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null | python3 "$ROOT/scripts/check-mobility-edge-logging.py" candidate > "$WORK/edge-other.after"
cmp -s "$WORK/edge-other.before" "$WORK/edge-other.after" || fail OTHER_CADDY_CONFIG_CHANGED
echo MOBILITY_SCOPED_LOGGING_CONFIG_OK
reload_edge
static_hashes > "$WORK/static.after"
cmp -s "$WORK/static.before" "$WORK/static.after" || fail STATIC_SITE_CHANGED
boundary
[[ "$(code "$URL/app")" == 200 ]]
[[ "$(code "$URL/app/login")" == 303 ]]
for path in clients opportunities inventory finance users dashboard; do
 [[ "$(code "$URL/app/$path")" == 401 ]] || fail ANONYMOUS_WEB_ACCESS
done
[[ "$(code "$URL/app/admin")" == 404 ]]
systemctl enable "$WEB"
systemctl is-active --quiet "$WEB"
CHANGED=0
echo MOBILITY_PRIVATE_WEB_DEPLOYED_READ_ONLY
echo NO_CRM_WRITES_OR_NEW_USERS
echo OWNER_BROWSER_ACCEPTANCE_PENDING
ROOT_APPLY
