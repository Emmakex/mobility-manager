#!/usr/bin/env bash
# Deploy web wiring while staff identity and enrollment socket stay disabled.
set -Eeuo pipefail
set +x
umask 077
export SYSTEMD_PAGER=cat SYSTEMD_COLORS=0
fail(){ echo "MOBILITY_STAFF_WEB_BLOCKED=$1" >&2; exit 1; }
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "${GITHUB_ACTIONS:-}" != true ]] || fail OPERATOR_HOST
[[ "$#" == 3 && ( "$1" == plan || "$1" == apply ) && "$2" =~ ^[a-f0-9]{40}$ && "$3" =~ ^[0-9]+$ ]] || fail ARGUMENTS
MODE="$1"; COMMIT="$2"; CI="$3"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"
[[ "$(git rev-parse HEAD)" == "$COMMIT" && -z "$(git status --porcelain --untracked-files=no)" ]] || fail CHECKOUT
if [[ "$MODE" == apply ]]; then
 curl -fsS --max-time 25 "https://api.github.com/repos/Emmakex/mobility-manager/actions/runs/$CI" |
  python3 -c 'import json,sys;r=json.load(sys.stdin);assert r["head_sha"]==sys.argv[1] and r["status"]=="completed" and r["conclusion"]=="success" and r["event"]=="push" and r["head_branch"]=="main"' "$COMMIT"
 echo MOBILITY_POST_MERGE_CI_OK
fi
WORK="$(mktemp -d "$HOME/mobility-staff-web.XXXXXXXX")"
trap 'rm -rf -- "$WORK"' EXIT
mkdir "$WORK/baseline"
git archive c46c4b8f2f28321194e7f5418fde65b47b5b3d8f src package.json | tar -xf - -C "$WORK/baseline"
sudo -v
exec 9>"$HOME/.mobility-web-upgrade.lock"; flock -n 9
exec 8>"$HOME/.mobility-identity-staging/.tls-rotation.lock"; flock -n 8
exec 7>"$HOME/.mobility-owner-pilot/.reactivation.lock"; flock -n 7
sudo bash -s -- "$MODE" "$REPO" "$WORK" "$COMMIT" <<'ROOT'
set -Eeuo pipefail
set +x
umask 077
export SYSTEMD_PAGER=cat SYSTEMD_COLORS=0
MODE="$1"; REPO="$2"; WORK="$3"; COMMIT="$4"
S=/etc/systemd/system
WEB=mobility-private-web.service
PROXY=mobility-connection-proxy.service
WS=mobility-private-web.socket
PS=mobility-connection-proxy.socket
OWNER=mobility-owner-session.socket
BS=mobility-caddy-bridge.socket
BRIDGE=mobility-caddy-bridge.service
STAFF=mobility-staff-enrollment
EDGE=kairoseth-edge-caddy
SITE=/srv/kairoseth/edge/sites/mobility-demo.caddy
URL=https://mobility.kairoseth.com
CAND="$REPO/deploy/runtime/staff"
EDGE_NEW="$REPO/deploy/edge/mobility-private-staff.caddy"
APPS=(/opt/mobility-web /opt/mobility-web-proxy)
CHANGED=0
BACKUP=""
STAGED=()
exec 6>/run/lock/mobility-writer-install.lock; flock -n 6
fail(){ echo "MOBILITY_STAFF_WEB_BLOCKED=$1" >&2; exit 1; }
closed(){
 for u in mobility-client-review.service mobility-client-review.socket mobility-client-grid.service mobility-client-grid.socket "$STAFF.service" "$STAFF.socket"; do
  [[ "$(systemctl show "$u" -p ActiveState --value)" == inactive ]] || return 1
 done
 for p in /run/mobility-client-review.sock /run/mobility-client-grid.sock /etc/mobility-writer/window.json "/run/$STAFF.sock"; do
  [[ ! -e "$p" && ! -L "$p" ]] || return 1
 done
}
http(){ curl -q --noproxy '*' -sS --max-time 25 -o /dev/null -w '%{http_code}' "$@"; }
boundary(){
 [[ "$(http "$URL/")" == 302 && "$(http "$URL/app")" == 200 && "$(http "$URL/app/login")" == 303 ]] || return 1
 for m in dashboard clients opportunities inventory finance users; do [[ "$(http "$URL/app/$m")" == 401 ]] || return 1; done
 [[ "$(http "$URL/clientes")" == 404 && "$(http "$URL/app/admin")" == 404 ]] || return 1
 python3 "$REPO/scripts/check-private-proxy.py" --unix || return 1
}
digest(){ docker exec "$EDGE" caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null | python3 "$REPO/scripts/check-mobility-edge-logging.py" "$1-groups"; }
validate(){ docker exec "$EDGE" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; }
reload(){ docker exec "$EDGE" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; }
replace_site(){ local tmp; tmp="$(mktemp "$(dirname "$SITE")/.mobility-staff.XXXXXXXX")" || return 1
 if ! install -o root -g root -m 0644 "$1" "$tmp" || ! mv -fT "$tmp" "$SITE"; then rm -f -- "$tmp"; return 1; fi
}
snapshot(){
 for u in mobility-connection-gateway.service mobility-crm-dashboard.socket; do
  systemctl is-active --quiet "$u" || return 1
  systemctl show "$u" -p InvocationID --value || return 1
 done
 sha256sum /etc/mobility-web/web.json /etc/mobility-connection/proxy-callback.json /etc/mobility-staff/client.json
}
ready(){
 local u="$1" marker="$2" invocation
 invocation="$(systemctl show "$u" -p InvocationID --value)"
 [[ "$invocation" =~ ^[a-f0-9]{32}$ ]] || return 1
 for i in $(seq 1 40); do
  [[ "$(systemctl show "$u" -p InvocationID --value)" == "$invocation" ]] || return 1
  if journalctl "_SYSTEMD_INVOCATION_ID=$invocation" --no-pager -o cat | grep -Fx "$marker" >/dev/null; then systemctl is-active --quiet "$u"; return $?; fi
  sleep 1
 done
 return 1
}
start_web(){
 systemctl start "$WS" "$PS" "$OWNER" || return 1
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
  echo MOBILITY_STAFF_WEB_ROLLBACK
  systemctl stop "$BS" "$BRIDGE" "$WEB" "$PROXY" "$OWNER" "$WS" "$PS" || ok=0
  if [[ "$ok" == 1 ]]; then
   for u in "$WEB" "$PROXY" "$OWNER"; do
    f="$S/$u.d/95-staff.conf"
    if [[ -e "$f" || -L "$f" ]]; then
     if [[ ! -L "$f" ]] && cmp -s "$f" "$CAND/$u.d/95-staff.conf"; then rm -- "$f" || ok=0; else ok=0; fi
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
   start_web && validate && reload && boundary && closed && [[ "$(digest review)" == "$(cat "$BACKUP/edge.digest")" ]] || ok=0
  fi
  if [[ "$ok" == 1 ]]; then echo MOBILITY_STAFF_WEB_ROLLBACK_OK; else echo MOBILITY_STAFF_WEB_ROLLBACK_REVIEW_REQUIRED >&2; fi
 fi
 if [[ "$rc" != 0 && "$CHANGED" == 0 ]]; then
  for p in "${STAGED[@]}"; do rm -rf -- "$p"; done
 fi
 [[ -z "$BACKUP" ]] || echo "BACKUP=$BACKUP"
 exit "$rc"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
closed || fail CLOSED_SERVICES
for u in "$WEB" "$PROXY" "$WS" "$PS" "$BS" "$OWNER"; do systemctl is-active --quiet "$u" || fail EXISTING_SERVICE_INACTIVE; done
for u in "$STAFF.service" "$STAFF.socket"; do
 cmp -s "$S/$u" "$CAND/$u" || fail STAFF_UNIT_MISMATCH
done
[[ "$(id -Gn mobility-staff)" == mobility-staff-read ]] || fail STAFF_GROUPS
[[ "$(stat -c '%U:%G:%a' /var/lib/mobility-staff/members)" == mobility-staff:mobility-staff-read:750 ]] || fail MEMBERS_CUSTODY
[[ "$(stat -c '%U:%G:%a' /var/lib/mobility-staff/audit)" == mobility-staff:mobility-staff-read:700 ]] || fail AUDIT_CUSTODY
[[ -z "$(find /var/lib/mobility-staff -type f -print -quit)" ]] || fail STAFF_RECORDS_NOT_EMPTY
for p in /etc/mobility-staff/client.json /etc/mobility-writer/journal-aes256.key /etc/mobility-web/web.json; do
 if runuser -u mobility-staff -- test -r "$p"; then fail STAFF_SECRET_EXPOSURE; fi
done
[[ -x /usr/bin/setfacl && -x /usr/bin/getfacl ]] || fail ACL_TOOL_MISSING
[[ -S /run/mobility-owner-session.sock && ! -L /run/mobility-owner-session.sock && "$(stat -c '%U:%G:%a' /run/mobility-owner-session.sock)" == root:mobility-writer:660 ]] || fail OWNER_SOCKET_CUSTODY
[[ "$(getfacl -cp /run/mobility-owner-session.sock | sed '/^$/d')" == $'user::rw-\ngroup::rw-\nother::---' ]] || fail OWNER_SOCKET_ACL_BASELINE
cmp -s "$S/$OWNER" "$REPO/deploy/runtime/writer/$OWNER" || fail OWNER_UNIT_BASELINE
[[ "$(systemctl show "$WEB" -p DropInPaths --value)" == "$S/$WEB.d/93-socket.conf $S/$WEB.d/94-review.conf" ]] || fail WEB_OVERRIDE_BASELINE
[[ "$(systemctl show "$PROXY" -p DropInPaths --value)" == "$S/$PROXY.d/92-web.conf $S/$PROXY.d/93-socket.conf $S/$PROXY.d/94-review.conf" ]] || fail PROXY_OVERRIDE_BASELINE
[[ -z "$(systemctl show "$OWNER" -p DropInPaths --value)" ]] || fail OWNER_OVERRIDE_BASELINE
for u in "$WEB" "$PROXY"; do
 cmp -s "$S/$u.d/94-review.conf" "$REPO/deploy/runtime/writer/$u.d/94-review.conf" || fail REVIEW_UNIT_BASELINE
done
for u in "$WEB" "$PROXY" "$OWNER"; do
 [[ ! -e "$S/$u.d/95-staff.conf" && ! -L "$S/$u.d/95-staff.conf" ]] || fail EXISTING_STAFF_OVERRIDE
done
[[ ! -L "$SITE" && "$(stat -c '%U:%G:%a' "$SITE")" == root:root:644 ]] || fail SITE_CUSTODY
cmp -s "$SITE" "$REPO/deploy/edge/mobility-private-review.caddy" || fail SITE_BASELINE
for path in "${APPS[@]}"; do
 [[ -d "$path/app" && ! -L "$path/app" ]] || fail APP_BASELINE
 diff -qr --no-dereference "$WORK/baseline/src" "$path/app/src" >/dev/null || fail INSTALLED_SOURCE_BASELINE
 cmp -s "$path/app/package.json" "$REPO/package.json" || fail PACKAGE_BASELINE
 [[ -z "$(find "$path/app" -xdev \( ! -user root -o ! -group root -o \( ! -type l -a -perm /022 \) \) -print -quit)" ]] || fail APP_CUSTODY
 for suffix in next previous failed; do [[ ! -e "$path/app.$suffix-$COMMIT" && ! -L "$path/app.$suffix-$COMMIT" ]] || fail DEPLOY_PATH; done
done
validate; digest review > "$WORK/edge.before"
boundary
echo MOBILITY_STAFF_WEB_BASELINE_OK
if [[ "$MODE" == plan ]]; then echo MOBILITY_STAFF_WEB_PLAN_OK; echo NO_CHANGES; exit 0; fi
BACKUP="$(mktemp -d /var/tmp/mobility-staff-web-backup.XXXXXXXX)"
cp -p "$SITE" "$BACKUP/site.before"
cp "$WORK/edge.before" "$BACKUP/edge.digest"
snapshot > "$BACKUP/services.before"
for path in "${APPS[@]}"; do
 next="$path/app.next-$COMMIT"
 STAGED+=("$next")
 cp -a "$path/app" "$next"
 rm -rf -- "$next/src"
 cp -a "$REPO/src" "$next/src"
 chown -hR root:root "$next"
 chmod -R a+rX,go-w "$next"
 diff -qr --no-dereference "$REPO/src" "$next/src" >/dev/null
done
closed; cmp -s "$SITE" "$BACKUP/site.before"
CHANGED=1
systemctl stop "$BS" "$BRIDGE" "$WEB" "$PROXY" "$OWNER" "$WS" "$PS"
for path in "${APPS[@]}"; do mv -T "$path/app" "$path/app.previous-$COMMIT"; mv -T "$path/app.next-$COMMIT" "$path/app"; done
for u in "$WEB" "$PROXY" "$OWNER"; do
 install -d -o root -g root -m 0755 "$S/$u.d"
 install -o root -g root -m 0644 "$CAND/$u.d/95-staff.conf" "$S/$u.d/95-staff.conf"
done
systemctl daemon-reload
systemd-analyze verify "$S/$WEB" "$S/$PROXY" "$S/$OWNER"
start_web
[[ "$(stat -c '%U:%G:%a' /run/mobility-owner-session.sock)" == root:mobility-writer:660 ]] || fail OWNER_SOCKET_MODE
[[ "$(getfacl -cp /run/mobility-owner-session.sock | sed '/^$/d')" == $'user::rw-\nuser:mobility-staff:rw-\ngroup::rw-\nmask::rw-\nother::---' ]] || fail OWNER_SOCKET_ACL
runuser -u mobility-staff -- test -w /run/mobility-owner-session.sock || fail OWNER_SOCKET_ACCESS
runuser -u mobility-staff -- test ! -r /etc/mobility-writer/client.json || fail WRITER_ACCESS
closed
replace_site "$EDGE_NEW"
digest staff > "$BACKUP/edge.after.digest"
cmp -s "$BACKUP/edge.digest" "$BACKUP/edge.after.digest" || fail EDGE_SCOPE
validate; reload; boundary
for origin in "$URL" https://invalid.example; do
 [[ "$(http -H "Origin: $origin" -H 'Content-Type: application/x-www-form-urlencoded' --data 'probe=denied' "$URL/app/users")" == 403 ]] || fail STAFF_POST_DENIAL
done
snapshot > "$BACKUP/services.after"
cmp -s "$BACKUP/services.before" "$BACKUP/services.after" || fail SERVICE_SNAPSHOT
closed
CHANGED=0
echo MOBILITY_STAFF_WEB_WIRING_READY
echo MOBILITY_STAFF_OWNER_SOCKET_ACL_OK
echo NO_STAFF_RUNTIME_ACTIVATION
echo NO_STAFF_ACCOUNTS
echo NO_CRM_WRITES
ROOT
