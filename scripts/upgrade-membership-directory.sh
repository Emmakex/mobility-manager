#!/usr/bin/env bash
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# Existing premium private UI only; upgrade the web runtime, not the proxy or CRM.
set -Eeuo pipefail
set +x
umask 077
fail(){ echo "$1" >&2; exit 1; }
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "$#" == 2 && "$1" == apply ]] || fail OPERATOR_APPLY_REQUIRED
[[ "${GITHUB_ACTIONS:-}" != true ]] || fail LIVE_APPLY_FORBIDDEN_IN_CI
BASE=2d5b2ef12f23804d7178c1afd4945233c4820bad
COMMIT="$2"
[[ "$COMMIT" =~ ^[a-f0-9]{40}$ ]] || fail EXACT_RELEASE_REQUIRED
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
[[ "$(git rev-parse HEAD)" == "$COMMIT" && -z "$(git status --porcelain --untracked-files=no)" ]] || fail RELEASE_CHECKOUT_MISMATCH
git merge-base --is-ancestor "$BASE" "$COMMIT"
git diff --quiet "$BASE" "$COMMIT" -- package.json package-lock.json deploy/runtime || fail UPGRADE_SCOPE_CHANGED
[[ "$(git diff --name-only "$BASE" "$COMMIT" -- src)" == "$(printf '%s\n' src/auth/web-access.ts src/runtime/private-web-lab.ts src/ui/private-workspace.ts)" ]] || fail UNEXPECTED_RUNTIME_CHANGES
sudo -n true || fail SUDO_REQUIRED
exec 9>"$HOME/.mobility-web-upgrade.lock"
flock -n 9 || fail UPGRADE_BUSY
exec 8>"$HOME/.mobility-identity-staging/.tls-rotation.lock"
flock -n 8 || fail TLS_MAINTENANCE_BUSY
exec 7>"$HOME/.mobility-owner-pilot/.reactivation.lock"
flock -n 7 || fail OWNER_MAINTENANCE_BUSY
WORK="$(mktemp -d "$HOME/.mobility-web-upgrade.XXXXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
git archive "$BASE" src package.json | tar -xf - -C "$WORK"
sudo -n bash -s -- "$ROOT" "$WORK" "$COMMIT" <<'ROOT_APPLY'
set -Eeuo pipefail
set +x
umask 077
ROOT="$1"; BASELINE="$2"; COMMIT="$3"
WEB=mobility-private-web.service
PROXY=mobility-connection-proxy.service
SOCKET=mobility-crm-dashboard.socket
GATEWAY=mobility-connection-gateway.service
WORKER=mobility-crm-dashboard.service
W=/opt/mobility-web
P=/opt/mobility-web-proxy
STAGE="app.next-$COMMIT"
OLD="app.previous-$COMMIT"
FAILED="app.failed-$COMMIT"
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
boundary(){
 python3 "$ROOT/scripts/check-private-gateway.py" &&
 python3 "$ROOT/scripts/check-private-proxy.py" &&
 [[ "$(curl -q --noproxy '*' -sS --max-time 25 -o /dev/null -w '%{http_code} %{redirect_url}' "$URL/")" == "302 $URL/app" ]] &&
 [[ "$(code "$URL/index.html")" == 404 ]] &&
 [[ "$(code "$URL/clientes")" == 404 ]] &&
 [[ "$(code "$URL/app")" == 200 ]] &&
 [[ "$(code "$URL/app/login")" == 303 ]] &&
 [[ "$(code -X POST -H 'Origin: https://mobility.kairoseth.com' "$URL/app/logout")" == 303 ]] &&
 [[ "$(code -X POST -H 'Origin: null' "$URL/app/logout")" == 403 ]] &&
 [[ "$(code -X POST -H 'Origin: https://invalid.example' "$URL/app/logout")" == 403 ]] &&
 [[ "$(code -X POST "$URL/app/logout")" == 403 ]] &&
 [[ "$(code "$URL/app/admin")" == 404 ]] || return 1
 for m in dashboard clients opportunities inventory finance users; do
  [[ "$(code "$URL/app/$m")" == 401 ]] || return 1
 done
 [[ "$(code -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$URL/mcp")" == 401 ]] || return 1
}
config_digest(){
 sha256sum /etc/mobility-web/web.json /etc/mobility-connection/proxy-callback.json /srv/kairoseth/edge/sites/mobility-demo.caddy | sha256sum | cut -d" " -f1
}
check_unchanged(){
 [[ "$(config_digest)" == "$config_before" ]] &&
 [[ "$(stat -c '%U:%G:%a' /run/mobility-crm-dashboard.sock)" == mobility-connection:mobility-web:660 ]] &&
 [[ "$(systemctl show "$PROXY" -p InvocationID --value)" == "$proxy_invocation" ]] &&
 [[ "$(systemctl show "$GATEWAY" -p InvocationID --value)" == "$gateway_invocation" ]] &&
 [[ "$(systemctl show "$SOCKET" -p InvocationID --value)" == "$socket_invocation" ]] &&
 [[ "$(systemctl show "$WORKER" -p InvocationID --value)" == "$worker_invocation" ]] &&
 cmp -s "$ROOT/deploy/edge/mobility-private-only.caddy" /srv/kairoseth/edge/sites/mobility-demo.caddy &&
 systemctl is-enabled --quiet "$WEB" && systemctl is-enabled --quiet "$PROXY"
}
for unit in "$WEB" "$PROXY" "$GATEWAY" "$SOCKET"; do systemctl is-active --quiet "$unit" || fail INACTIVE_BASELINE; done
[[ "$(systemctl show "$WEB" -p WorkingDirectory --value)" == "$W/app" && "$(systemctl show "$PROXY" -p WorkingDirectory --value)" == "$P/app" ]] || fail RUNTIME_BASELINE_MISMATCH
[[ -z "$(systemctl show "$WEB" -p DropInPaths --value)" && "$(systemctl show "$PROXY" -p DropInPaths --value)" == /etc/systemd/system/mobility-connection-proxy.service.d/92-web.conf ]] || fail UNIT_BASELINE_MISMATCH
cmp -s "$ROOT/deploy/runtime/$WEB" "/etc/systemd/system/$WEB" || fail WEB_UNIT_MISMATCH
cmp -s "$ROOT/deploy/runtime/$PROXY" "/etc/systemd/system/$PROXY" || fail PROXY_UNIT_MISMATCH
cmp -s /etc/systemd/system/mobility-connection-proxy.service.d/92-web.conf <(printf '%s\n' '[Service]' "WorkingDirectory=$P/app" 'ExecStart=' "ExecStart=/opt/mobility-runtime/node/bin/node --experimental-strip-types $P/app/src/runtime/private-proxy-runtime.ts") || fail PROXY_OVERRIDE_MISMATCH
proxy_invocation="$(systemctl show "$PROXY" -p InvocationID --value)"
gateway_invocation="$(systemctl show "$GATEWAY" -p InvocationID --value)"
socket_invocation="$(systemctl show "$SOCKET" -p InvocationID --value)"
worker_invocation="$(systemctl show "$WORKER" -p InvocationID --value)"
config_before="$(config_digest)"
[[ "$config_before" =~ ^[a-f0-9]{64}$ ]] || fail CONFIG_DIGEST_FAILED
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 1048576 ]] || fail MEMORY_HEADROOM
df -Pk /opt | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail DISK_HEADROOM
check_unchanged || fail LIVE_BASELINE_MISMATCH
for path in "$W" "$P"; do
 [[ -d "$path" && ! -L "$path" && -d "$path/app" && ! -L "$path/app" ]] || fail INVALID_RUNTIME_DIRECTORY
 [[ "$(stat -c '%U:%G:%a' "$path")" == root:root:755 ]] || fail RUNTIME_CUSTODY
 bad="$(find "$path/app" -xdev \( ! -user root -o ! -group root -o \( ! -type l -a -perm /022 \) \) -print -quit)"
 [[ -z "$bad" ]] || fail RUNTIME_CUSTODY
 for name in "$STAGE" "$OLD" "$FAILED"; do
  [[ ! -e "$path/$name" && ! -L "$path/$name" ]] || fail UPGRADE_PATH_EXISTS
 done
 diff -qr --no-dereference "$BASELINE/src" "$path/app/src" >/dev/null || fail DEPLOYED_SOURCE_MISMATCH
 cmp -s "$BASELINE/package.json" "$path/app/package.json" || fail DEPLOYED_PACKAGE_MISMATCH
 if [[ "$path" == "$P" ]]; then continue; fi
 install -d -o root -g root -m 0755 "$path/$STAGE"
 cp -a "$path/app/node_modules" "$path/app/package.json" "$path/$STAGE/"
 cp -a --no-preserve=ownership "$ROOT/src" "$path/$STAGE/"
 chown -hR root:root "$path/$STAGE"
 chmod -R go-w "$path/$STAGE"
 chmod -R a+rX "$path/$STAGE"
done
boundary || fail EXISTING_HTTP_BOUNDARY_FAILED
echo MOBILITY_WEB_UPGRADE_STAGED
rollback(){
 local rc=$?
 trap - EXIT INT TERM
 if [[ "$rc" != 0 && "$CHANGED" == 1 ]]; then
  echo MOBILITY_WEB_UPGRADE_ROLLBACK
  if systemctl stop "$WEB"; then
   local ok=1
   for path in "$W"; do
    if [[ -d "$path/$OLD" && ! -L "$path/$OLD" ]]; then
     if [[ -d "$path/app" ]]; then mv -T "$path/app" "$path/$FAILED" || ok=0; fi
     if [[ ! -e "$path/app" && ! -L "$path/app" ]]; then mv -T "$path/$OLD" "$path/app" || ok=0; else ok=0; fi
    fi
   done
   if [[ "$ok" == 1 ]] && systemctl start "$WEB" && wait_ready "$WEB" MOBILITY_PRIVATE_WEB_LISTENER_READY &&
    check_unchanged && boundary; then
     echo MOBILITY_WEB_UPGRADE_ROLLBACK_OK
   else
     echo MOBILITY_WEB_UPGRADE_ROLLBACK_REQUIRES_REVIEW >&2
   fi
  else
   echo MOBILITY_WEB_UPGRADE_ROLLBACK_REQUIRES_REVIEW >&2
  fi
 fi
 exit "$rc"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
CHANGED=1
# Only the private web runtime changes; existing MCP proxy continues serving.
systemctl stop "$WEB"
for path in "$W"; do
 mv -T "$path/app" "$path/$OLD"
 mv -T "$path/$STAGE" "$path/app"
done
systemctl start "$WEB"
wait_ready "$WEB" MOBILITY_PRIVATE_WEB_LISTENER_READY || fail WEB_NOT_READY
check_unchanged || fail EXISTING_SERVICES_CHANGED
boundary || fail NEW_HTTP_BOUNDARY_FAILED
curl -q --noproxy '*' -fsS --max-time 25 "$URL/app" | python3 -c 'import sys;s=sys.stdin.read();assert "ESPACIO EMPRESARIAL PRIVADO" in s and "Iniciar sesión" in s'
CHANGED=0
echo MOBILITY_MEMBERSHIP_DIRECTORY_DEPLOYED_READ_ONLY
echo EXISTING_PROXY_CRM_AND_IDENTITY_UNCHANGED
echo OWNER_BROWSER_ACCEPTANCE_PENDING
ROOT_APPLY
