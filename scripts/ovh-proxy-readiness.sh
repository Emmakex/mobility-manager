#!/usr/bin/env bash
# Read-only inventory for the independent private proxy and existing Caddy bridge.
# Never print full process arguments, configuration contents, environment or credentials.
set -Eeuo pipefail
export LC_ALL=C
EDGE=kairoseth-edge-caddy
echo "=== MOBILITY PROXY PORT ==="
for port in 18083 18084 18085 18086 18446; do
  addresses="$(ss -H -ltn "sport = :$port" | awk '{print $4}')"
  printf 'tcp[%s]: %s\n' "$port" "${addresses:-free}"
done
[[ "$(ss -H -ltn 'sport = :18083' | awk '{print $4}')" == 127.0.0.1:18083 ]]
[[ "$(ss -H -ltn 'sport = :18446' | awk '{print $4}')" == 127.0.0.1:18446 ]]
if [[ -z "$(ss -H -ltn 'sport = :18086')" ]]; then echo MOBILITY_PROXY_PORT_AVAILABLE; else echo MOBILITY_PROXY_PORT_OCCUPIED; fi
echo "=== EXISTING SERVICES ==="
for unit in mobility-crm-health.service mobility-connection-gateway.service "mobility-tls-renewal@$(id -un).timer"; do
  printf '%s: ' "$unit"; systemctl is-active "$unit"
done
printf 'proxy_unit_load_state=%s\n' "$(systemctl show -p LoadState --value mobility-connection-proxy.service)"
if getent passwd mobility-proxy >/dev/null || getent group mobility-proxy >/dev/null; then echo PROXY_IDENTITY_PRESENT; else echo PROXY_IDENTITY_ABSENT; fi
echo "=== CADDY MOUNT METADATA ==="
[[ "$(timeout 10 docker inspect --format '{{.State.Running}}' "$EDGE")" == true ]]
timeout 10 docker inspect --format '{{range .Mounts}}{{println .Type .Destination .RW}}{{end}}' "$EDGE"
echo "=== EXISTING HOST BRIDGE UNIT NAMES ==="
# Unit names and states only, including socket units; no ExecStart or drop-ins.
for kind in service socket; do
  systemctl list-units --all --type="$kind" --no-pager --no-legend --plain | awk 'tolower($1) ~ /(caddy|edge|bridge|proxy)/ {print $1,$2,$3,$4}'
  systemctl --user list-units --all --type="$kind" --no-pager --no-legend --plain 2>/dev/null | awk 'tolower($1) ~ /(caddy|edge|bridge|proxy)/ {print $1,$2,$3,$4}' || true
done
echo "=== CADDY UPSTREAM TRANSPORT TYPES ==="
if timeout 10 docker exec "$EDGE" wget -q -O - http://127.0.0.1:2019/config/ 2>/dev/null | python3 -c '
import json,sys,collections
b=sys.stdin.buffer.read(4194305)
if len(b)>4194304: sys.exit(1)
doc=json.loads(b);counts=collections.Counter()
def visit(x):
    if isinstance(x,dict):
        if x.get("handler")=="reverse_proxy":
            for u in x.get("upstreams",[]):
                d=u.get("dial","")
                if isinstance(d,str):
                    counts["unix_socket" if d.startswith(("unix/","unixgram/","unixpacket/")) else "other"]+=1
        for v in x.values(): visit(v)
    elif isinstance(x,list):
        for v in x: visit(v)
visit(doc.get("apps",{}).get("http",{}))
print("unix_socket_upstreams="+str(counts["unix_socket"]))
print("other_upstreams="+str(counts["other"]))
'; then :; else echo CADDY_UPSTREAM_INVENTORY_UNKNOWN; fi
echo "=== CAPACITY ==="
awk '/^MemAvailable:|^SwapTotal:|^SwapFree:/ {print}' /proc/meminfo
df -h /
echo MOBILITY_PROXY_READINESS_COMPLETE
echo NO_HOST_CHANGES
