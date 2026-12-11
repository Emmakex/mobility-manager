#!/usr/bin/env bash
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# Closed writer web integration. No writer activation or cloud changes.
set -Eeuo pipefail
set +x
umask 077
export SYSTEMD_PAGER=cat SYSTEMD_COLORS=0
fail(){ echo "MOBILITY_INTEGRATION_BLOCKED: $1" >&2; exit 1; }
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "${GITHUB_ACTIONS:-}" != true ]] || fail OPERATOR_HOST_REQUIRED
[[ $# == 3 && "$1" == apply && "$2" =~ ^[a-f0-9]{40}$ && "$3" =~ ^[0-9]+$ ]] || fail EXACT_COMMIT_AND_CI_REQUIRED
COMMIT="$2"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
[[ "$(git rev-parse HEAD)" == "$COMMIT" && -z "$(git status --porcelain --untracked-files=no)" ]] || fail CHECKOUT_MISMATCH
curl -fsS --max-time 25 "https://api.github.com/repos/Emmakex/mobility-manager/actions/runs/$3" |
 python3 -c 'import json,sys;r=json.load(sys.stdin);ok=r["head_sha"]==sys.argv[1] and r["status"]=="completed" and r["conclusion"]=="success" and r["event"]=="push" and r["head_branch"]=="main";sys.exit("MOBILITY_POST_MERGE_CI_BLOCKED") if not ok else print("MOBILITY_POST_MERGE_CI_OK")' "$COMMIT"
git diff --exit-code c46c4b8f2f28321194e7f5418fde65b47b5b3d8f "$COMMIT" -- src deploy package.json package-lock.json
WORK="$(mktemp -d "$HOME/mobility-review-install.XXXXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
mkdir "$WORK/baseline"
git archive fba808b910e13218c462bdd76a30e19a60efafd8 src package.json | tar -xf - -C "$WORK/baseline"
sudo -v
exec 9>"$HOME/.mobility-web-upgrade.lock"; flock -n 9
exec 8>"$HOME/.mobility-identity-staging/.tls-rotation.lock"; flock -n 8
exec 7>"$HOME/.mobility-owner-pilot/.reactivation.lock"; flock -n 7
sudo bash -s -- "$ROOT" "$WORK" "$COMMIT" <<'ROOT_APPLY'
set -Eeuo pipefail
set +x
umask 077
export SYSTEMD_PAGER=cat SYSTEMD_COLORS=0
REPO="$1"; WORK="$2"; COMMIT="$3"
S=/etc/systemd/system
WEB=mobility-private-web.service
PROXY=mobility-connection-proxy.service
WS=mobility-private-web.socket
PS=mobility-connection-proxy.socket
OWNER=mobility-owner-session.socket
BS=mobility-caddy-bridge.socket
BRIDGE=mobility-caddy-bridge.service
EDGE=kairoseth-edge-caddy
SITE=/srv/kairoseth/edge/sites/mobility-demo.caddy
URL=https://mobility.kairoseth.com
STAGED=f4fa5b37d699e112c4680be9991be5db2d5933fd
STAGE="/opt/mobility-writer-stage-$STAGED"
CAND="$REPO/deploy/runtime/writer"
EDGE_NEW="$REPO/deploy/edge/mobility-private-review.caddy"
APPS=(/opt/mobility-web /opt/mobility-web-proxy)
WRITER=(mobility-client-review.service mobility-client-review.socket mobility-client-grid.service mobility-client-grid.socket)
BACKUP="$(mktemp -d /var/tmp/mobility-review-backup.XXXXXXXX)"
CHANGED=0
STAGED_PATHS=()
exec 6>/run/lock/mobility-writer-install.lock; flock -n 6
fail(){ echo "MOBILITY_INTEGRATION_BLOCKED: $1" >&2; exit 1; }
closed(){
 for unit in "${WRITER[@]}"; do
  [[ "$(systemctl show "$unit" -p ActiveState --value)" == inactive && "$(systemctl show "$unit" -p UnitFileState --value)" == static ]] || return 1
 done
 for path in /run/mobility-client-review.sock /run/mobility-client-grid.sock /etc/mobility-writer/window.json; do
  [[ ! -e "$path" && ! -L "$path" ]] || return 1
 done
}
code(){ curl -q --noproxy '*' -fsS --max-time 25 -o /dev/null -w '%{http_code}' "$@" 2>/dev/null || true; }
# curl without --fail is necessary for expected negative HTTP statuses.
http(){ curl -q --noproxy '*' -sS --max-time 25 -o /dev/null -w '%{http_code}' "$@"; }
boundary(){
 [[ "$(http "$URL/")" == 302 && "$(http "$URL/app")" == 200 && "$(http "$URL/app/login")" == 303 ]] || return 1
 for m in dashboard clients opportunities inventory finance users; do [[ "$(http "$URL/app/$m")" == 401 ]] || return 1; done
 [[ "$(http "$URL/clientes")" == 404 && "$(http "$URL/app/admin")" == 404 ]] || return 1
 [[ "$(http -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$URL/mcp")" == 401 ]] || return 1
 python3 "$REPO/scripts/check-private-proxy.py" --unix || return 1
}
digest(){ docker exec "$EDGE" caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null | python3 "$REPO/scripts/check-mobility-edge-logging.py" "$1-groups"; }
validate(){ docker exec "$EDGE" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; }
reload(){ docker exec "$EDGE" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; }
replace_site(){
 local tmp; tmp="$(mktemp "$(dirname "$SITE")/.mobility-review.XXXXXXXX")" || return 1
 if ! install -o root -g root -m 0644 "$1" "$tmp" || ! mv -fT "$tmp" "$SITE"; then rm -f -- "$tmp"; return 1; fi
}
snapshot(){
 for unit in mobility-connection-gateway.service mobility-crm-dashboard.socket; do
  systemctl is-active --quiet "$unit" || return 1
  systemctl show "$unit" -p InvocationID --value || return 1
 done
 sha256sum /etc/mobility-web/web.json /etc/mobility-connection/proxy-callback.json
}
ready(){
 local unit="$1" marker="$2" invocation
 invocation="$(systemctl show "$unit" -p InvocationID --value)"
 [[ "$invocation" =~ ^[a-f0-9]{32}$ ]] || return 1
 for i in $(seq 1 40); do
  [[ "$(systemctl show "$unit" -p InvocationID --value)" == "$invocation" ]] || return 1
  if journalctl "_SYSTEMD_INVOCATION_ID=$invocation" --no-pager -o cat | grep -Fx "$marker" >/dev/null; then systemctl is-active --quiet "$unit"; return $?; fi
  sleep 1
 done
 return 1
}
start_web(){
 systemctl start "$WS" "$PS" || return 1
 if [[ "$1" == review ]]; then systemctl start "$OWNER" || return 1; fi
 systemctl start "$WEB" || return 1
 ready "$WEB" MOBILITY_PRIVATE_WEB_LISTENER_READY || return 1
 systemctl start "$PROXY" || return 1
 ready "$PROXY" MOBILITY_PRIVATE_PROXY_LISTENER_READY || return 1
 systemctl start "$BS" || return 1
}
rollback(){
 local rc=$? ok=1
 trap - EXIT INT TERM
 set +e
 if [[ "$rc" != 0 && "$CHANGED" == 1 ]]; then
  echo MOBILITY_INTEGRATION_ROLLBACK
  systemctl stop "$BS" "$BRIDGE" || ok=0
  systemctl stop "$WEB" "$PROXY" "$OWNER" "$WS" "$PS" || ok=0
  if [[ "$ok" == 1 ]]; then
   for unit in "$WEB" "$PROXY"; do
    f="$S/$unit.d/94-review.conf"
    if [[ -e "$f" || -L "$f" ]]; then
     if [[ ! -L "$f" ]] && cmp -s "$f" "$CAND/$unit.d/94-review.conf"; then rm -- "$f" || ok=0; else ok=0; fi
    fi
   done
   for path in "${APPS[@]}"; do
    old="$path/app.previous-$COMMIT"
    if [[ -d "$old" && ! -L "$old" ]]; then
     if [[ -d "$path/app" ]]; then mv -T "$path/app" "$path/app.failed-$COMMIT" || ok=0; fi
     if [[ ! -e "$path/app" && ! -L "$path/app" ]]; then mv -T "$old" "$path/app" || ok=0; else ok=0; fi
    fi
   done
   if cmp -s "$SITE" "$EDGE_NEW"; then replace_site "$BACKUP/site.before" || ok=0; elif ! cmp -s "$SITE" "$BACKUP/site.before"; then ok=0; fi
   systemctl daemon-reload || ok=0
  fi
  if [[ "$ok" == 1 ]]; then
   start_web legacy && validate && reload && boundary && closed && [[ "$(digest candidate)" == "$(cat "$BACKUP/edge.digest")" ]] || ok=0
  fi
  if [[ "$ok" == 1 ]]; then echo MOBILITY_INTEGRATION_ROLLBACK_OK; else echo MOBILITY_ROLLBACK_REQUIRES_REVIEW >&2; fi
 fi
 if [[ "$rc" != 0 && "$CHANGED" == 0 ]]; then
  for path in "${STAGED_PATHS[@]}"; do rm -rf -- "$path"; done
 fi
 echo "BACKUP=$BACKUP"
 exit "$rc"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
closed || fail WRITER_NOT_CLOSED
[[ "$(systemctl show "$OWNER" -p ActiveState --value)" == inactive && ! -e /run/mobility-owner-session.sock && ! -L /run/mobility-owner-session.sock ]] || fail OWNER_SOCKET_BASELINE
for unit in "$WEB" "$PROXY" "$WS" "$PS" "$BS"; do systemctl is-active --quiet "$unit"; done
for unit in "${WRITER[@]}" "$OWNER"; do cmp -s "$S/$unit" "$CAND/$unit" || fail UNIT_BASELINE; done
[[ "$(systemctl show "$WEB" -p DropInPaths --value)" == "$S/$WEB.d/93-socket.conf" ]] || fail WEB_OVERRIDE_BASELINE
[[ "$(systemctl show "$PROXY" -p DropInPaths --value)" == "$S/$PROXY.d/92-web.conf $S/$PROXY.d/93-socket.conf" ]] || fail PROXY_OVERRIDE_BASELINE
for unit in "$WEB" "$PROXY"; do
 cmp -s "$S/$unit.d/93-socket.conf" "$REPO/deploy/runtime/hardened/$unit.d/93-socket.conf" || fail SOCKET_OVERRIDE_BASELINE
 [[ ! -e "$S/$unit.d/94-review.conf" && ! -L "$S/$unit.d/94-review.conf" ]] || fail EXISTING_REVIEW_OVERRIDE
done
[[ "$(stat -c '%U:%G:%a' "$STAGE")" == root:root:700 && "$(cat "$STAGE/REVISION")" == "$STAGED" ]] || fail STAGE_CUSTODY
(cd "$STAGE"; sha256sum --strict -c SHA256SUMS --quiet)
diff -qr --no-dereference "$STAGE/app/src" "$REPO/src"
[[ ! -L "$SITE" && "$(stat -c '%U:%G:%a' "$SITE")" == root:root:644 ]] || fail SITE_CUSTODY
cmp -s "$SITE" "$REPO/deploy/edge/mobility-private-only.caddy"
cp -p "$SITE" "$BACKUP/site.before"
validate; digest candidate > "$BACKUP/edge.digest"
boundary
snapshot > "$BACKUP/services.before"
for path in "${APPS[@]}"; do
 [[ -d "$path/app" && ! -L "$path/app" ]] || fail APP_BASELINE
 diff -qr --no-dereference "$WORK/baseline/src" "$path/app/src"
 cmp -s "$path/app/package.json" "$REPO/package.json"
 for suffix in next previous failed; do [[ ! -e "$path/app.$suffix-$COMMIT" && ! -L "$path/app.$suffix-$COMMIT" ]] || fail EXISTING_DEPLOY_PATH; done
 [[ -z "$(find "$path/app" -xdev \( ! -user root -o ! -group root -o \( ! -type l -a -perm /022 \) \) -print -quit)" ]] || fail APP_CUSTODY
 next="$path/app.next-$COMMIT"
 STAGED_PATHS+=("$next")
 cp -a "$path/app" "$next"
 rm -rf -- "$next/src"
 cp -a "$STAGE/app/src" "$next/src"
 chown -hR root:root "$next"
 chmod -R a+rX,go-w "$next"
 diff -qr --no-dereference "$REPO/src" "$next/src"
done
runuser -u mobility-web -- test -r "/opt/mobility-web/app.next-$COMMIT/src/runtime/private-web-runtime.ts"
runuser -u mobility-proxy -- test -r "/opt/mobility-web-proxy/app.next-$COMMIT/src/runtime/private-proxy-runtime.ts"
echo MOBILITY_WEB_PROXY_STAGED
closed; cmp -s "$SITE" "$BACKUP/site.before"
CHANGED=1
systemctl stop "$BS" "$BRIDGE"
systemctl stop "$WEB" "$PROXY" "$WS" "$PS"
for path in "${APPS[@]}"; do mv -T "$path/app" "$path/app.previous-$COMMIT"; mv -T "$path/app.next-$COMMIT" "$path/app"; done
for unit in "$WEB" "$PROXY"; do install -o root -g root -m 0644 "$CAND/$unit.d/94-review.conf" "$S/$unit.d/94-review.conf"; done
systemctl daemon-reload
systemd-analyze verify "$S/$WEB" "$S/$PROXY" "$S/$OWNER"
start_web review
[[ -S /run/mobility-owner-session.sock && ! -L /run/mobility-owner-session.sock && "$(stat -c '%U:%G:%a' /run/mobility-owner-session.sock)" == root:mobility-writer:660 ]] || fail OWNER_SOCKET_CUSTODY
closed
echo MOBILITY_PRIVATE_WEB_INTEGRATED
cmp -s "$SITE" "$BACKUP/site.before" || fail SITE_CHANGED_DURING_INTEGRATION
replace_site "$EDGE_NEW" || fail SITE_REPLACEMENT
digest review > "$BACKUP/edge.after.digest" || fail EDGE_ADAPTATION
cmp -s "$BACKUP/edge.digest" "$BACKUP/edge.after.digest" || fail EDGE_SCOPE_MISMATCH
echo MOBILITY_EDGE_SCOPE_EQUIVALENT
validate || fail EDGE_VALIDATION
reload || fail EDGE_RELOAD
boundary || fail POST_RELOAD_BOUNDARY
for origin in "$URL" https://invalid.example; do
 [[ "$(http -H "Origin: $origin" -H 'Content-Type: application/x-www-form-urlencoded' --data 'probe=denied' "$URL/app/clients")" == 403 ]] || fail UNAUTHENTICATED_POST
done
[[ -z "$(ss -H -ltn 'sport = :18086 or sport = :18087')" ]] || fail OLD_TCP_LISTENERS
snapshot > "$BACKUP/services.after"
cmp -s "$BACKUP/services.before" "$BACKUP/services.after" || fail SERVICE_SNAPSHOT_MISMATCH
[[ "$(stat -c '%U:%G:%a' /var/lib/mobility-client-journal)" == root:root:700 && "$(stat -c '%U:%G:%a:%s' /etc/mobility-writer/journal-aes256.key)" == root:root:600:32 ]] || fail JOURNAL_CUSTODY
closed
CHANGED=0
echo MOBILITY_10C19_WEB_INTEGRATION_OK
echo NO_WRITER_ACTIVATION
echo NO_JOURNAL_CUSTODY_TRANSFER
echo NO_KEY_EXPORTED
echo NO_IAM_CHANGES
echo NO_CRM_WRITES
ROOT_APPLY
