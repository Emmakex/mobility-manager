#!/usr/bin/env bash
# Owner-operated default denial, issuer-only or explicit STS-only probe; no activation.
set -Eeuo pipefail
set +x
umask 077
[[ "$#" == 0 || ( "$#" == 1 && "$1" == --issuer-only ) || ( "$#" == 2 && ( "$1" == --sts-only || "$1" == --account-only ) && "$2" =~ ^[0-9]{6,20}$ ) ]]
[[ "$(id -un)" == ubuntu && "$(hostname -s)" == kairoseth-devops-01 && "${GITHUB_ACTIONS:-}" != true ]]
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE=/opt/mobility-runtime/node/bin/node
ISSUER="$HOME/.mobility-identity-staging"
WRITER="$HOME/.mobility-writer-staging"
UNIT=mobility-writer-denial.service
NET=(-p IPAddressDeny=any -p IPAddressAllow=127.0.0.1/32)
ARGS=("$@")
if [[ "${1:-}" == --sts-only || "${1:-}" == --account-only ]]; then
  # Resolve outside the isolated runtime, restrict to a single public IPv4.
  resolve_public_ipv4(){
    python3 - "$1" <<'PY'
import socket,ipaddress,sys
host=sys.argv[1]
if host not in ("sts.googleapis.com","iamcredentials.googleapis.com"): raise SystemExit("PROBE_HOST_INVALID")
addresses=sorted({x[4][0] for x in socket.getaddrinfo(host,443,socket.AF_INET,socket.SOCK_STREAM)})
valid=[a for a in addresses if ipaddress.ip_address(a).is_global and not ipaddress.ip_address(a).is_multicast]
if not valid: raise SystemExit("STS_PUBLIC_IPV4_UNAVAILABLE")
print(valid[0])
PY
  }
  IP="$(resolve_public_ipv4 sts.googleapis.com)"
  NET+=(-p "IPAddressAllow=$IP/32")
  ARGS+=("$IP")
  if [[ "$1" == --account-only ]]; then
    IAM_IP="$(resolve_public_ipv4 iamcredentials.googleapis.com)"
    NET+=(-p "IPAddressAllow=$IAM_IP/32")
    ARGS+=("$IAM_IP")
  fi
fi
[[ "$("$NODE" --version)" == v22.16.0 && -d "$ROOT/node_modules" ]]
for d in "$ISSUER" "$WRITER"; do
  [[ -d "$d" && ! -L "$d" && "$(stat -c '%u:%a' "$d")" == "$(id -u):700" ]]
done
for name in client.json public-identity.json; do
  [[ -f "$WRITER/$name" && ! -L "$WRITER/$name" && "$(stat -c '%u:%a' "$WRITER/$name")" == "$(id -u):600" ]]
done
[[ -f "$ISSUER/tls.crt" && ! -L "$ISSUER/tls.crt" && "$(stat -c '%u' "$ISSUER/tls.crt")" == "$(id -u)" ]]
# Serialize with TLS maintenance, use current CA only, never copy admin or reader secrets.
exec 9>"$ISSUER/.tls-rotation.lock"
flock -n 9
openssl x509 -in "$ISSUER/tls.crt" -noout -checkend 3600 >/dev/null
sudo -v
[[ "$(systemctl show "$UNIT" -p LoadState --value)" == not-found ]]
if getent passwd mobility-writer-denial >/dev/null || getent group mobility-writer-denial >/dev/null; then
  echo WRITER_OS_IDENTITY_COLLISION >&2
  exit 1
fi
STAGE="$(sudo mktemp -d /opt/mobility-writer-denial.XXXXXXXX)"
cleanup(){
  local rc=$?
  trap - EXIT
  if systemctl is-active --quiet "$UNIT"; then sudo systemctl stop "$UNIT" || exit 1; fi
  sudo rm -rf -- "$STAGE"
  exit "$rc"
}
trap cleanup EXIT
sudo cp -a "$ROOT/src" "$ROOT/scripts" "$ROOT/node_modules" "$ROOT/package.json" "$STAGE/"
sudo chown -hR root:root "$STAGE"
sudo chmod -R go-w,a+rX "$STAGE"
echo "=== ISOLATED WRITER ISSUER PROBE ==="
sudo systemd-run --unit="$UNIT" --wait --pipe --collect \
  -p DynamicUser=yes -p User=mobility-writer-denial \
  -p "WorkingDirectory=$STAGE" \
  -p "LoadCredential=client.json:$WRITER/client.json" \
  -p "LoadCredential=public-identity.json:$WRITER/public-identity.json" \
  -p "LoadCredential=tls.crt:$ISSUER/tls.crt" \
  -p ProtectSystem=strict -p ProtectHome=true -p PrivateTmp=true \
  -p PrivateDevices=true -p NoNewPrivileges=true \
  -p ProtectKernelTunables=true -p ProtectKernelModules=true \
  -p ProtectControlGroups=true -p RestrictSUIDSGID=true \
  -p 'RestrictAddressFamilies=AF_UNIX AF_INET' \
  "${NET[@]}" \
  -p CapabilityBoundingSet= -p AmbientCapabilities= \
  -p 'UnsetEnvironment=NODE_OPTIONS NODE_PATH' \
  -p LimitCORE=0 -p UMask=0077 -p MemoryMax=384M \
  -p TasksMax=64 -p RuntimeMaxSec=45 -p Restart=no \
  "$NODE" --experimental-strip-types "$STAGE/scripts/check-disabled-writer.ts" "${ARGS[@]}"
for name in mobility-crm-health.service mobility-connection-gateway.service mobility-connection-proxy.service; do
  systemctl is-active --quiet "$name"
  echo "$name: OK"
done
echo MOBILITY_WRITER_TRANSIENT_PROBE_OK
