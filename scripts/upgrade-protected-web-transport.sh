#!/usr/bin/env bash
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# Coordinated private web/proxy/bridge socket upgrade. No identity or CRM changes.
set -Eeuo pipefail
set +x
umask 077
fail(){ echo "$1" >&2; exit 1; }
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "$#" == 2 && "$1" == apply ]] || fail OPERATOR_APPLY_REQUIRED
[[ "${GITHUB_ACTIONS:-}" != true ]] || fail LIVE_APPLY_FORBIDDEN_IN_CI
BASE=2d5b2ef12f23804d7178c1afd4945233c4820bad
MEMBERS=8788e91588611f3a898428098d1c2fcf18eb92d3
COMMIT="$2"
[[ "$COMMIT" =~ ^[a-f0-9]{40}$ ]] || fail EXACT_RELEASE_REQUIRED
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
[[ "$(git rev-parse HEAD)" == "$COMMIT" && -z "$(git status --porcelain --untracked-files=no)" ]] || fail RELEASE_CHECKOUT_MISMATCH
git merge-base --is-ancestor "$BASE" "$COMMIT"
git diff --quiet "$BASE" "$COMMIT" -- package.json package-lock.json deploy/runtime/mobility-private-web.service deploy/runtime/mobility-connection-proxy.service deploy/edge/mobility-caddy-bridge.service deploy/edge/mobility-caddy-bridge.socket || fail UPGRADE_SCOPE_CHANGED
[[ "$(git diff --name-only "$BASE" "$COMMIT" -- src)" == "$(printf '%s\n' src/auth/web-access.ts src/runtime/connection-proxy.ts src/runtime/private-proxy-runtime.ts src/runtime/private-web-lab.ts src/runtime/private-web-runtime.ts src/ui/private-workspace.ts)" ]] || fail UNEXPECTED_RUNTIME_CHANGES
sudo -n true || fail SUDO_REQUIRED
exec 9>"$HOME/.mobility-web-upgrade.lock"
flock -n 9 || fail UPGRADE_BUSY
exec 8>"$HOME/.mobility-identity-staging/.tls-rotation.lock"
flock -n 8 || fail TLS_MAINTENANCE_BUSY
exec 7>"$HOME/.mobility-owner-pilot/.reactivation.lock"
flock -n 7 || fail OWNER_MAINTENANCE_BUSY
WORK="$(mktemp -d "$HOME/.mobility-web-upgrade.XXXXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
mkdir "$WORK/premium" "$WORK/members"
git archive "$BASE" src package.json | tar -xf - -C "$WORK/premium"
git archive "$MEMBERS" src package.json | tar -xf - -C "$WORK/members"
sudo -n bash -s -- "$ROOT" "$WORK" "$COMMIT" <<'ROOT_APPLY'
set -Eeuo pipefail
set +x
umask 077
ROOT="$1"; BASELINE="$2"; COMMIT="$3"
BASELINE="$BASELINE/premium"
MEMBER_BASELINE="$(dirname "$BASELINE")/members"
WEB=mobility-private-web.service
WS=mobility-private-web.socket
PS=mobility-connection-proxy.socket
BRIDGE=mobility-caddy-bridge.service
BS=mobility-caddy-bridge.socket
SYSTEM=/etc/systemd/system
HARD="$ROOT/deploy/runtime/hardened"
TRANSPORT=tcp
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
 { if [[ "$TRANSPORT" == unix ]]; then python3 "$ROOT/scripts/check-private-proxy.py" --unix; else python3 "$ROOT/scripts/check-private-proxy.py"; fi; } &&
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
 [[ "$(systemctl show "$GATEWAY" -p InvocationID --value)" == "$gateway_invocation" ]] &&
 [[ "$(systemctl show "$SOCKET" -p InvocationID --value)" == "$socket_invocation" ]] &&
 [[ "$(systemctl show "$WORKER" -p InvocationID --value)" == "$worker_invocation" ]] &&
 cmp -s "$ROOT/deploy/edge/mobility-private-only.caddy" /srv/kairoseth/edge/sites/mobility-demo.caddy &&
 systemctl is-enabled --quiet "$WEB" && systemctl is-enabled --quiet "$PROXY"
}
for unit in "$WEB" "$PROXY" "$GATEWAY" "$SOCKET" "$BS"; do systemctl is-active --quiet "$unit" || fail INACTIVE_BASELINE; done
[[ "$(systemctl show "$WEB" -p WorkingDirectory --value)" == "$W/app" && "$(systemctl show "$PROXY" -p WorkingDirectory --value)" == "$P/app" ]] || fail RUNTIME_BASELINE_MISMATCH
[[ -z "$(systemctl show "$WEB" -p DropInPaths --value)" && "$(systemctl show "$PROXY" -p DropInPaths --value)" == /etc/systemd/system/mobility-connection-proxy.service.d/92-web.conf ]] || fail UNIT_BASELINE_MISMATCH
cmp -s "$ROOT/deploy/runtime/$WEB" "/etc/systemd/system/$WEB" || fail WEB_UNIT_MISMATCH
cmp -s "$ROOT/deploy/runtime/$PROXY" "/etc/systemd/system/$PROXY" || fail PROXY_UNIT_MISMATCH
cmp -s /etc/systemd/system/mobility-connection-proxy.service.d/92-web.conf <(printf '%s\n' '[Service]' "WorkingDirectory=$P/app" 'ExecStart=' "ExecStart=/opt/mobility-runtime/node/bin/node --experimental-strip-types $P/app/src/runtime/private-proxy-runtime.ts") || fail PROXY_OVERRIDE_MISMATCH

gateway_invocation="$(systemctl show "$GATEWAY" -p InvocationID --value)"
socket_invocation="$(systemctl show "$SOCKET" -p InvocationID --value)"
worker_invocation="$(systemctl show "$WORKER" -p InvocationID --value)"
config_before="$(config_digest)"
[[ "$config_before" =~ ^[a-f0-9]{64}$ ]] || fail CONFIG_DIGEST_FAILED
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 1048576 ]] || fail MEMORY_HEADROOM
df -Pk /opt | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail DISK_HEADROOM
check_unchanged || fail LIVE_BASELINE_MISMATCH
# Exact known bridge and unit state. No existing socket overrides may be overwritten.
cmp -s "$ROOT/deploy/edge/$BRIDGE" "$SYSTEM/$BRIDGE" || fail BRIDGE_UNIT_MISMATCH
cmp -s "$ROOT/deploy/edge/$BS" "$SYSTEM/$BS" || fail BRIDGE_SOCKET_MISMATCH
[[ -z "$(systemctl show "$BRIDGE" -p DropInPaths --value)" && -z "$(systemctl show "$BS" -p DropInPaths --value)" ]] || fail BRIDGE_OVERRIDE_PRESENT
systemctl is-enabled --quiet "$BS" || fail BRIDGE_SOCKET_NOT_ENABLED
[[ "$(stat -c '%U:%G:%a' /run)" == root:root:755 ]] || fail RUN_CUSTODY
[[ "$(id -gn mobility-proxy)" == mobility-proxy ]] || fail PROXY_GROUP
for file in "$SYSTEM/$WS" "$SYSTEM/$PS" "$SYSTEM/$WEB.d/93-socket.conf" "$SYSTEM/$PROXY.d/93-socket.conf" /run/mobility-private-web.sock /run/mobility-connection-proxy.sock; do
 [[ ! -e "$file" && ! -L "$file" ]] || fail SOCKET_PATH_ALREADY_EXISTS
done
for unit in "$WS" "$PS"; do
 [[ "$(systemctl show "$unit" -p LoadState --value)" == not-found ]] || fail SOCKET_UNIT_ALREADY_EXISTS
done
for path in "$W" "$P"; do
 [[ -d "$path" && ! -L "$path" && -d "$path/app" && ! -L "$path/app" ]] || fail INVALID_RUNTIME_DIRECTORY
 [[ "$(stat -c '%U:%G:%a' "$path")" == root:root:755 ]] || fail RUNTIME_CUSTODY
 bad="$(find "$path/app" -xdev \( ! -user root -o ! -group root -o \( ! -type l -a -perm /022 \) \) -print -quit)"
 [[ -z "$bad" ]] || fail RUNTIME_CUSTODY
 for name in "$STAGE" "$OLD" "$FAILED"; do
  [[ ! -e "$path/$name" && ! -L "$path/$name" ]] || fail UPGRADE_PATH_EXISTS
 done
 if ! diff -qr --no-dereference "$BASELINE/src" "$path/app/src" >/dev/null; then
  [[ "$path" == "$W" ]] && diff -qr --no-dereference "$MEMBER_BASELINE/src" "$path/app/src" >/dev/null || fail DEPLOYED_SOURCE_MISMATCH
 fi
 cmp -s "$BASELINE/package.json" "$path/app/package.json" || fail DEPLOYED_PACKAGE_MISMATCH
 install -d -o root -g root -m 0755 "$path/$STAGE"
 cp -a "$path/app/node_modules" "$path/app/package.json" "$path/$STAGE/"
 cp -a --no-preserve=ownership "$ROOT/src" "$path/$STAGE/"
 chown -hR root:root "$path/$STAGE"
 chmod -R go-w "$path/$STAGE"
 chmod -R a+rX "$path/$STAGE"
done
boundary || fail EXISTING_HTTP_BOUNDARY_FAILED
echo MOBILITY_PROTECTED_TRANSPORT_STAGED
# Paths are created only after the above preflight. Existing unit contents are fixed.
restore_units(){
 local ok=0
 systemctl disable "$WS" "$PS" >/dev/null 2>&1 || true
 for pair in "$WS" "$PS" "$WEB.d/93-socket.conf" "$PROXY.d/93-socket.conf"; do
  if [[ -e "$SYSTEM/$pair" ]]; then
   if cmp -s "$HARD/$pair" "$SYSTEM/$pair"; then rm -- "$SYSTEM/$pair" || ok=1; else ok=1; fi
  fi
 done
 if cmp -s "$HARD/$BRIDGE" "$SYSTEM/$BRIDGE"; then
  install -m 0644 "$ROOT/deploy/edge/$BRIDGE" "$SYSTEM/$BRIDGE" || ok=1
 elif ! cmp -s "$ROOT/deploy/edge/$BRIDGE" "$SYSTEM/$BRIDGE"; then ok=1; fi
 systemctl daemon-reload || ok=1
 return "$ok"
}
rollback(){
 local rc=$?
 trap - EXIT INT TERM
 if [[ "$rc" != 0 && "$CHANGED" == 1 ]]; then
  echo MOBILITY_PROTECTED_TRANSPORT_ROLLBACK
  local ok=0
  systemctl stop "$BS" "$BRIDGE" "$PROXY" "$WEB" || ok=1
  for unit in "$PS" "$WS"; do
   if [[ "$(systemctl show "$unit" -p LoadState --value)" == loaded ]]; then
    systemctl stop "$unit" || ok=1
   fi
  done
  if [[ "$ok" == 0 ]]; then
   restore_units || ok=1
   for path in "$W" "$P"; do
    if [[ -d "$path/$OLD" && ! -L "$path/$OLD" ]]; then
     if [[ -d "$path/app" ]]; then mv -T "$path/app" "$path/$FAILED" || ok=1; fi
     if [[ ! -e "$path/app" && ! -L "$path/app" ]]; then mv -T "$path/$OLD" "$path/app" || ok=1; else ok=1; fi
    fi
   done
   TRANSPORT=tcp
   if [[ "$ok" == 0 ]] && systemctl start "$WEB" && wait_ready "$WEB" MOBILITY_PRIVATE_WEB_LISTENER_READY &&
    systemctl start "$PROXY" && wait_ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY &&
    systemctl start "$BS" && check_unchanged && boundary; then
    echo MOBILITY_PROTECTED_TRANSPORT_ROLLBACK_OK
   else
    echo MOBILITY_PROTECTED_TRANSPORT_ROLLBACK_REQUIRES_REVIEW >&2
   fi
  else
   echo MOBILITY_PROTECTED_TRANSPORT_ROLLBACK_REQUIRES_REVIEW >&2
  fi
 fi
 exit "$rc"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
CHANGED=1
systemctl stop "$BS" "$BRIDGE"
systemctl stop "$PROXY" "$WEB"
for path in "$W" "$P"; do
 mv -T "$path/app" "$path/$OLD"
 mv -T "$path/$STAGE" "$path/app"
done
for pair in "$WS" "$PS" "$WEB.d/93-socket.conf" "$PROXY.d/93-socket.conf"; do
 install -D -o root -g root -m 0644 "$HARD/$pair" "$SYSTEM/$pair"
done
install -o root -g root -m 0644 "$HARD/$BRIDGE" "$SYSTEM/$BRIDGE"
systemctl daemon-reload
systemd-analyze verify "$SYSTEM/$WS" "$SYSTEM/$PS" "$SYSTEM/$WEB" "$SYSTEM/$PROXY" "$SYSTEM/$BRIDGE"
systemctl start "$WS" "$PS"
for path in /run/mobility-private-web.sock /run/mobility-connection-proxy.sock; do
 [[ -S "$path" && ! -L "$path" && "$(stat -c '%U:%G:%a' "$path")" == root:mobility-proxy:660 ]] || fail PROTECTED_SOCKET_CUSTODY
done
systemctl start "$WEB"
wait_ready "$WEB" MOBILITY_PRIVATE_WEB_LISTENER_READY || fail WEB_NOT_READY
systemctl start "$PROXY"
wait_ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY || fail PROXY_NOT_READY
# Unrelated unprivileged user must receive permission denied, not merely a connection failure.
runuser -u nobody -- python3 - <<'PY'
import errno,socket
for path in ("/run/mobility-private-web.sock","/run/mobility-connection-proxy.sock"):
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
        s.settimeout(2)
        try:s.connect(path)
        except OSError as e:
            if e.errno != errno.EACCES:raise
        else:raise SystemExit("UNAUTHORIZED_LOCAL_SOCKET_ACCESS")
print("MOBILITY_UNRELATED_USER_DENIED")
PY
[[ -z "$(ss -H -ltn 'sport = :18086 or sport = :18087')" ]] || fail OLD_TCP_LISTENERS_PRESENT
TRANSPORT=unix
python3 "$ROOT/scripts/check-private-proxy.py" --unix
systemctl start "$BS"
check_unchanged || fail EXISTING_SERVICES_CHANGED
boundary || fail NEW_HTTP_BOUNDARY_FAILED
systemctl enable "$WS" "$PS"
systemctl is-enabled --quiet "$WS" && systemctl is-enabled --quiet "$PS" || fail BOOT_ENABLE_FAILED
CHANGED=0
echo MOBILITY_PROTECTED_WEB_TRANSPORT_DEPLOYED
echo MOBILITY_MEMBERSHIP_DIRECTORY_DEPLOYED_READ_ONLY
echo EXISTING_CRM_AND_IDENTITY_UNCHANGED
echo OWNER_BROWSER_ACCEPTANCE_PENDING
ROOT_APPLY
