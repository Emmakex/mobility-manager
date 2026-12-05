#!/usr/bin/env bash
# Owner-operated installation of the private health service only. Run as the unprivileged staging operator.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" != 0 && "$#" == 0 ]] || { echo OPERATOR_REQUIRED; exit 1; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE="$(command -v node)"
[[ "$NODE" == /*/bin/node && "$(node --version)" == v22.16.0 ]]
NODE_ROOT="$(dirname "$(dirname "$NODE")")"
: "${MOBILITY_CRM_WORKBOOK_ID:?}"
: "${MOBILITY_CRM_FEDERATION_AUDIENCE:?}"
: "${MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT:?}"
[[ "$MOBILITY_CRM_WORKBOOK_ID" =~ ^[A-Za-z0-9_-]{20,150}$ ]]
[[ "$MOBILITY_CRM_FEDERATION_AUDIENCE" =~ ^//iam\.googleapis\.com/projects/[0-9]{6,20}/locations/global/workloadIdentityPools/[a-z][a-z0-9-]{3,31}/providers/[a-z][a-z0-9-]{3,31}$ ]]
[[ "$MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT" =~ ^mobility-crm-reader@[a-z][a-z0-9-]{4,29}\.iam\.gserviceaccount\.com$ ]]
test -d "$ROOT/node_modules"
test -f "$ROOT/deploy/runtime/mobility-crm-health.service"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
mkdir -m 700 "$WORK/credentials"
node --experimental-strip-types "$ROOT/scripts/prepare-runtime-credentials.ts" "$HOME/.mobility-identity-staging" "$WORK/credentials"
printf '%s\n' \
  "MOBILITY_CRM_ISSUER_DIR=/etc/mobility-runtime/credentials" \
  "MOBILITY_CRM_WORKBOOK_ID=$MOBILITY_CRM_WORKBOOK_ID" \
  "MOBILITY_CRM_FEDERATION_AUDIENCE=$MOBILITY_CRM_FEDERATION_AUDIENCE" \
  "MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT=$MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT" > "$WORK/runtime.env"
# Check and stage only the intended fixed names. No replacement of existing state.
sudo -v
sudo bash -s -- "$ROOT" "$NODE_ROOT" "$WORK" "$HOME" <<'ROOT_INSTALL'
set -Eeuo pipefail
umask 077
APP="$1"; NODE_SRC="$2"; PRIVATE="$3"; OP_HOME="$4"
USER_NAME=mobility-runtime
UNIT=mobility-crm-health.service
fail(){ echo "$1" >&2; exit 1; }
for p in /opt/mobility-runtime /etc/mobility-runtime "/etc/systemd/system/$UNIT"; do
  [[ ! -e "$p" && ! -L "$p" ]] || fail RUNTIME_PATH_ALREADY_EXISTS
done
if getent passwd "$USER_NAME" >/dev/null || getent group "$USER_NAME" >/dev/null; then fail RUNTIME_IDENTITY_ALREADY_EXISTS; fi
[[ "$(systemctl show -p LoadState --value "$UNIT")" == not-found ]] || fail RUNTIME_UNIT_ALREADY_EXISTS
[[ -x /usr/sbin/nologin ]] || fail NOLOGIN_UNAVAILABLE
[[ -d "$APP/node_modules" && -x "$NODE_SRC/bin/node" ]]
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 1048576 ]] || fail RUNTIME_MEMORY_HEADROOM
for p in /opt /etc; do
  df -Pk "$p" | awk 'NR==2 {ok=($4-1048576 >= $2/5)} END {exit !ok}' || fail RUNTIME_DISK_HEADROOM
done
useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$USER_NAME"
[[ "$(id -Gn "$USER_NAME")" == "$USER_NAME" ]] || fail RUNTIME_UNEXPECTED_GROUPS
install -d -m 0755 /opt/mobility-runtime /opt/mobility-runtime/app /opt/mobility-runtime/node
cp -a --no-preserve=ownership "$NODE_SRC/." /opt/mobility-runtime/node/
for p in src scripts node_modules; do
  cp -a --no-preserve=ownership "$APP/$p" /opt/mobility-runtime/app/
done
install -m 0644 "$APP/package.json" /opt/mobility-runtime/app/package.json
chown -hR root:root /opt/mobility-runtime
chmod -R go-w /opt/mobility-runtime
# umask 077 plus copied source permissions can otherwise block the service user's traversal.
chmod -R a+rX /opt/mobility-runtime
install -d -o root -g "$USER_NAME" -m 0710 /etc/mobility-runtime /etc/mobility-runtime/credentials
for name in client.json public-identity.json tls.crt; do
  install -o "$USER_NAME" -g "$USER_NAME" -m 0400 "$PRIVATE/credentials/$name" "/etc/mobility-runtime/credentials/$name"
done
install -o root -g root -m 0600 "$PRIVATE/runtime.env" /etc/mobility-runtime/runtime.env
runuser -u "$USER_NAME" -- test -r /etc/mobility-runtime/credentials/client.json
if runuser -u "$USER_NAME" -- test -r "$OP_HOME/.mobility-identity-staging/config.json"; then fail ADMIN_CONFIG_READABLE; fi
if runuser -u "$USER_NAME" -- test -w /var/run/docker.sock; then fail DOCKER_SOCKET_WRITABLE; fi
if runuser -u "$USER_NAME" -- test -w /opt/mobility-runtime/app; then fail RELEASE_WRITABLE; fi
echo MOBILITY_RUNTIME_OS_ISOLATION_OK
install -o root -g root -m 0644 "$APP/deploy/runtime/$UNIT" "/etc/systemd/system/$UNIT"
systemd-analyze verify "/etc/systemd/system/$UNIT"
systemctl daemon-reload
systemctl start "$UNIT"
INVOCATION="$(systemctl show "$UNIT" -p InvocationID --value)"
[[ "$INVOCATION" =~ ^[0-9a-f]{32}$ && "$INVOCATION" != 00000000000000000000000000000000 ]]
HEALTH=0
for attempt in $(seq 1 60); do
  if [[ "$(systemctl show "$UNIT" -p InvocationID --value)" != "$INVOCATION" ]]; then fail RUNTIME_RESTARTED_BEFORE_HEALTH; fi
  if journalctl "_SYSTEMD_INVOCATION_ID=$INVOCATION" --no-pager -o cat | grep -Fxq MOBILITY_RUNTIME_HEALTH_OK; then HEALTH=1; break; fi
  if ! systemctl is-active --quiet "$UNIT"; then fail RUNTIME_NOT_ACTIVE; fi
  sleep 2
done
[[ "$HEALTH" == 1 ]] || fail RUNTIME_HEALTH_NOT_OBSERVED
systemctl is-active --quiet "$UNIT"
echo MOBILITY_RUNTIME_SYSTEMD_HEALTH_OK
# Deliberately do not enable boot startup yet: identity containers still restart:no.
echo MOBILITY_RUNTIME_STARTED_NOT_ENABLED
ROOT_INSTALL
