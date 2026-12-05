#!/usr/bin/env bash
# Read-only; no secrets, configs, process command lines or workloads enumerated.
set -Eeuo pipefail
echo "=== MOBILITY OVH PREFLIGHT ==="
printf 'ARCH='; uname -m
printf 'CPU_CORES='; getconf _NPROCESSORS_ONLN
df -Pk / | awk 'NR==2 {printf "ROOT_KIB_TOTAL=%s ROOT_KIB_AVAILABLE=%s ROOT_USE=%s\n",$2,$4,$5}'
awk '/^MemTotal:|^MemAvailable:|^SwapTotal:|^SwapFree:/ {print $1,$2,$3}' /proc/meminfo
for binary in node npm docker systemctl curl openssl git getent; do
  if command -v "$binary" >/dev/null 2>&1; then printf '%s=AVAILABLE\n' "$binary"; else printf '%s=MISSING\n' "$binary"; fi
done
if command -v node >/dev/null 2>&1; then printf 'NODE_VERSION='; node --version; fi
if command -v docker >/dev/null 2>&1; then
  if timeout 8 docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then echo DOCKER_ACCESS=OK; else echo DOCKER_ACCESS=UNVERIFIED; fi
  if docker compose version >/dev/null 2>&1; then echo COMPOSE=AVAILABLE; else echo COMPOSE=UNAVAILABLE; fi
fi
if command -v systemctl >/dev/null 2>&1; then
  if systemctl --user show-environment >/dev/null 2>&1; then echo USER_SYSTEMD=AVAILABLE; else echo USER_SYSTEMD=UNVERIFIED; fi
fi
if command -v timedatectl >/dev/null 2>&1; then
  sync="$(timedatectl show -p NTPSynchronized --value 2>/dev/null || true)"
  case "$sync" in yes|no) echo "NTP_SYNCHRONIZED=$sync";; *) echo NTP_SYNCHRONIZED=UNKNOWN;; esac
fi
if command -v ss >/dev/null 2>&1; then
  for port in 80 443 18082 18446; do
    if ss -H -ltn "sport = :$port" | grep -q .; then echo "TCP_${port}=LISTENING"; else echo "TCP_${port}=NOT_OBSERVED"; fi
  done
fi
if getent ahosts mobility.kairoseth.com >/dev/null 2>&1; then echo MOBILITY_DNS=RESOLVES; else echo MOBILITY_DNS=UNVERIFIED; fi
for host in sheets.googleapis.com sts.googleapis.com iamcredentials.googleapis.com; do
  if curl --silent --show-error --output /dev/null --connect-timeout 5 --max-time 10 "https://$host/" 2>/dev/null; then echo "$host=HTTPS_REACHABLE"; else echo "$host=HTTPS_UNVERIFIED"; fi
done
echo MOBILITY_PREFLIGHT_DONE
