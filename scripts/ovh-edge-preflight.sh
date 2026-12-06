#!/usr/bin/env bash
# Read-only central HTTPS edge inventory. No raw config, container env or secrets.
set -Eeuo pipefail
export LC_ALL=C
EDGE=kairoseth-edge-caddy
HOST=mobility.kairoseth.com
fail(){ echo "$1" >&2; exit 1; }
[[ "$(timeout 10 docker inspect --format '{{.State.Running}}' "$EDGE")" == true ]] || fail EDGE_NOT_RUNNING
echo "=== CADDY ==="
timeout 10 docker exec "$EDGE" caddy version
echo "=== EDGE NETWORKS ==="
timeout 10 docker inspect --format '{{.HostConfig.NetworkMode}}' "$EDGE"
timeout 10 docker inspect --format '{{range $name,$net := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$EDGE"
echo "=== CONFIG MOUNT DESTINATIONS ==="
timeout 10 docker inspect --format '{{range .Mounts}}{{println .Type .Destination .RW}}{{end}}' "$EDGE"
echo "=== PUBLISHED PORTS ==="
timeout 10 docker port "$EDGE"
echo "=== MOBILITY LOCAL SERVICES ==="
for unit in mobility-connection-gateway.service mobility-crm-health.service "mobility-tls-renewal@$(id -un).timer"; do
  printf '%s: ' "$unit"
  systemctl is-active "$unit"
done
for port in 18083 18446 18084; do
  printf 'tcp[%s]: ' "$port"
  address="$(ss -H -ltn "sport = :$port" | awk '{print $4}')"
  if [[ -z "$address" ]]; then echo free; else printf '%s\n' "$address"; fi
done
[[ "$(ss -H -ltn 'sport = :18083' | awk '{print $4}')" == 127.0.0.1:18083 ]] || fail GATEWAY_BIND_MISMATCH
echo "=== ROUTE INVENTORY ==="
if timeout 10 docker exec "$EDGE" wget -q -O - http://127.0.0.1:2019/config/ 2>/dev/null | python3 -c '
import json,sys,fnmatch
raw=sys.stdin.buffer.read(4194305)
if len(raw)>4194304: sys.exit(1)
doc=json.loads(raw)
hosts=[]
def visit(x):
    if isinstance(x,dict):
        for k,v in x.items():
            if k=="host" and isinstance(v,list):hosts.extend(y.lower() for y in v if isinstance(y,str))
            visit(v)
    elif isinstance(x,list):
        for y in x:visit(y)
visit(doc.get("apps",{}).get("http",{}))
host="mobility.kairoseth.com"
print("exact_host_match="+("yes" if host in hosts else "no"))
print("possible_wildcard_match="+("yes" if any("*" in x and fnmatch.fnmatchcase(host,x) for x in hosts) else "no"))
print("social_host_match="+("yes" if "social.kairoseth.com" in hosts else "no"))
'; then :; else echo CADDY_ROUTE_INVENTORY_UNKNOWN; fi
echo "=== EXISTING BRIDGE TYPES ==="
# Names and published-port metadata only, restricted to edge-related containers.
timeout 10 docker ps --format '{{.Names}} {{.Ports}}' | awk 'tolower($1) ~ /(caddy|bridge|proxy)/ {print}'
echo "=== DNS ==="
if getent ahostsv4 "$HOST" >/dev/null; then echo MOBILITY_DNS_RESOLVES; else echo MOBILITY_DNS_UNRESOLVED; fi
echo "=== CAPACITY ==="
awk '/^MemAvailable:|^SwapTotal:|^SwapFree:/ {print}' /proc/meminfo
df -h /
echo MOBILITY_EDGE_PREFLIGHT_COMPLETE
echo NO_EDGE_CHANGES
