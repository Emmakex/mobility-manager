#!/usr/bin/env bash
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# Existing private web deployment only; no changes to any runtime or identity.
set -Eeuo pipefail
set +x
umask 077
fail(){ echo "$1" >&2; exit 1; }
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "$#" == 2 && "$1" == apply ]] || fail OPERATOR_APPLY_REQUIRED
[[ "${GITHUB_ACTIONS:-}" != true ]] || fail LIVE_APPLY_FORBIDDEN_IN_CI
COMMIT="$2"
[[ "$COMMIT" =~ ^[a-f0-9]{40}$ ]] || fail EXACT_RELEASE_REQUIRED
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
[[ "$(git rev-parse HEAD)" == "$COMMIT" && -z "$(git status --porcelain --untracked-files=no)" ]] || fail RELEASE_CHECKOUT_MISMATCH
sudo -n true || fail SUDO_REQUIRED
exec 9>"$HOME/.mobility-web-upgrade.lock"
flock -n 9 || fail WEB_MAINTENANCE_BUSY
exec 8>"$HOME/.mobility-identity-staging/.tls-rotation.lock"
flock -n 8 || fail TLS_MAINTENANCE_BUSY
exec 7>"$HOME/.mobility-owner-pilot/.reactivation.lock"
flock -n 7 || fail OWNER_MAINTENANCE_BUSY
sudo -n bash -s -- "$ROOT" <<'ROOT_APPLY'
set -Eeuo pipefail
set +x
umask 077
ROOT="$1"
SITE=/srv/kairoseth/edge/sites/mobility-demo.caddy
EDGE=kairoseth-edge-caddy
URL=https://mobility.kairoseth.com
BASELINE="$ROOT/deploy/edge/mobility-private-web.caddy"
CANDIDATE="$ROOT/deploy/edge/mobility-private-only.caddy"
WORK="$(mktemp -d /var/tmp/mobility-private-edge.XXXXXXXX)"
CHANGED=0
RELOAD_ATTEMPTED=0
fail(){ echo "$1" >&2; exit 1; }
units=(mobility-private-web.service mobility-connection-proxy.service mobility-connection-gateway.service mobility-crm-dashboard.socket mobility-crm-dashboard.service mobility-caddy-bridge.socket)
snapshot(){
 for unit in "${units[@]}"; do
  systemctl is-active --quiet "$unit" || return 1
  systemctl show "$unit" -p InvocationID --value || return 1
 done
 sha256sum /etc/mobility-web/web.json /etc/mobility-connection/proxy-callback.json
 stat -c '%U:%G:%a' /run/mobility-crm-dashboard.sock
}
code(){ curl -q --noproxy '*' -sS --max-time 25 -o /dev/null -w '%{http_code}' "$@"; }
root_redirect(){
 local method="$1" result status destination classification
 local -a options=()
 [[ "$method" != HEAD ]] || options+=(-I)
 result="$(curl -q --noproxy '*' -sS --max-time 25 -o /dev/null -w '%{http_code} %{redirect_url}' "${options[@]}" "${@:2}" "$URL/")" || return 1
 status="${result%% *}"
 destination="${result#* }"
 classification=unexpected
 if [[ "$destination" == "$URL/app" ]]; then classification=expected
 elif [[ -z "$destination" ]]; then classification=missing
 fi
 [[ "$status" =~ ^[0-9]{3}$ ]] || status=unknown
 printf 'MOBILITY_ROOT_%s_HTTP=%s TARGET=%s\n' "$method" "$status" "$classification"
 [[ "$status" == 302 && "$classification" == expected ]]
}
digest(){
 docker exec "$EDGE" caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null |
 python3 "$ROOT/scripts/check-mobility-edge-logging.py" candidate
}
validate(){ docker exec "$EDGE" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; }
reload(){ docker exec "$EDGE" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; }
replace(){
 local tmp
 tmp="$(mktemp "$(dirname "$SITE")/.mobility-private-replace.XXXXXXXX")" || return 1
 if ! install -o root -g root -m 0644 "$1" "$tmp" || ! mv -fT "$tmp" "$SITE"; then rm -f -- "$tmp"; return 1; fi
}
boundary(){
 python3 "$ROOT/scripts/check-private-gateway.py" &&
 python3 "$ROOT/scripts/check-private-proxy.py" &&
 [[ "$(code "$URL/app")" == 200 ]] &&
 [[ "$(code "$URL/app/login")" == 303 ]] &&
 [[ "$(code -X POST -H 'Origin: https://mobility.kairoseth.com' "$URL/app/logout")" == 303 ]] &&
 [[ "$(code -X POST -H 'Origin: null' "$URL/app/logout")" == 403 ]] &&
 [[ "$(code -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$URL/mcp")" == 401 ]] || return 1
 for m in dashboard clients opportunities inventory finance users; do
  [[ "$(code "$URL/app/$m")" == 401 ]] || return 1
 done
 for m in /app/admin /admin /api /realms/master/.well-known/openid-configuration /realms/mobility-connection/account /realms/mobility-connection/protocol/openid-connect/token/introspect; do
  [[ "$(code "$URL$m")" == 404 ]] || return 1
 done
}
rollback(){
 local rc=$?
 trap - EXIT INT TERM
 if [[ "$rc" != 0 && "$CHANGED" == 1 ]]; then
  echo MOBILITY_PRIVATE_EDGE_ROLLBACK
  # Restore only this site, never overwrite unrelated project configurations.
  if { cmp -s "$SITE" "$WORK/site.before" || { cmp -s "$SITE" "$CANDIDATE" && replace "$WORK/site.before"; }; } && validate &&
   { [[ "$RELOAD_ATTEMPTED" == 0 ]] || reload; } &&
   [[ "$(code "$URL/")" == 200 ]] && boundary; then
   echo MOBILITY_PRIVATE_EDGE_ROLLBACK_OK
  else
   echo MOBILITY_PRIVATE_EDGE_ROLLBACK_REQUIRES_REVIEW >&2
  fi
 fi
 echo "Private evidence directory: $WORK"
 exit "$rc"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
[[ -f "$SITE" && ! -L "$SITE" && "$(stat -c '%U:%G:%a' "$SITE")" == root:root:644 ]] || fail SITE_CUSTODY
cmp -s "$BASELINE" "$SITE" || fail SITE_BASELINE_MISMATCH
python3 "$ROOT/scripts/check-private-only-edge.py" "$BASELINE" "$CANDIDATE"
snapshot > "$WORK/services.before"
cp -p "$SITE" "$WORK/site.before"
validate || fail CURRENT_CADDY_INVALID
digest > "$WORK/other.before"
docker exec -i "$EDGE" caddy adapt --config - --adapter caddyfile < "$CANDIDATE" 2>/dev/null |
 python3 "$ROOT/scripts/check-mobility-edge-logging.py" candidate >/dev/null
boundary || fail EXISTING_HTTP_BOUNDARY_FAILED
[[ "$(code "$URL/")" == 200 ]] || fail DEMO_BASELINE_MISMATCH
cmp -s "$WORK/site.before" "$SITE" || fail SITE_CHANGED_DURING_PREFLIGHT
[[ "$(digest)" == "$(cat "$WORK/other.before")" ]] || fail OTHER_EDGE_CHANGED
echo MOBILITY_PRIVATE_EDGE_PREFLIGHT_OK
CHANGED=1
replace "$CANDIDATE"
digest > "$WORK/other.after"
cmp -s "$WORK/other.before" "$WORK/other.after" || fail OTHER_EDGE_CHANGED
docker exec "$EDGE" cat /etc/caddy/sites/mobility-demo.caddy | cmp -s "$CANDIDATE" - || fail CONTAINER_SITE_BYTES_MISMATCH
validate || fail CANDIDATE_CADDY_INVALID
RELOAD_ATTEMPTED=1
reload || fail CADDY_RELOAD_FAILED
if ! root_redirect GET; then
 # Additional origin-only observation, without accepting it in place of public HTTPS.
 echo MOBILITY_ROOT_LOOPBACK_DIAGNOSTIC
 root_redirect GET --resolve mobility.kairoseth.com:443:127.0.0.1 || true
 fail ROOT_REDIRECT_FAILED
fi
root_redirect HEAD || fail HEAD_REDIRECT_FAILED
[[ "$(code -X POST "$URL/")" == 405 ]] || fail ROOT_METHOD_POLICY_FAILED
for m in /index.html /clientes /oportunidades /transportes /flota /inventario /finanzas /agenda /revisiones /dashboard.css /transport-calculator.js /transport-quote.js /transport-operation.js /transport-finance.js; do
 [[ "$(code "$URL$m")" == 404 ]] || fail LEGACY_DEMO_STILL_PUBLIC
done
boundary || fail PRIVATE_HTTP_BOUNDARY_FAILED
snapshot > "$WORK/services.after"
cmp -s "$WORK/services.before" "$WORK/services.after" || fail RUNTIME_OR_CONFIG_CHANGED
[[ "$(digest)" == "$(cat "$WORK/other.before")" ]] || fail OTHER_EDGE_CHANGED
CHANGED=0
echo MOBILITY_ROOT_REDIRECT_OK
echo MOBILITY_PUBLIC_DEMO_RETIRED
echo MOBILITY_PRIVATE_APP_AND_MCP_BOUNDARY_OK
echo MOBILITY_EXISTING_SERVICES_UNCHANGED
echo MOBILITY_PRIVATE_ONLY_COMPLETE
ROOT_APPLY
