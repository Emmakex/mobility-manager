#!/usr/bin/env bash
# Owner-operated installation of inactive staff units; never starts services.
set -Eeuo pipefail
set +x
umask 077
stage=PREFLIGHT
trap 'rc=$?; echo "MOBILITY_STAFF_STAGE_FAILED_AT=$stage LINE=$LINENO" >&2; exit "$rc"' ERR
fail(){ echo "MOBILITY_STAFF_STAGE_BLOCKED=$1" >&2; exit 1; }
[[ "$(id -u)" == 0 && "$(hostname -s)" == kairoseth-devops-01 && "$#" == 2 ]] || fail ROOT_HOST_REQUIRED
MODE="$1"
[[ "$MODE" == plan || "$MODE" == apply ]] || fail INVALID_MODE
STAGING="$2"
[[ "$STAGING" == /home/ubuntu/.mobility-staff-staging ]] || fail STAGING_PATH
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP=/opt/mobility-staff-enrollment
CONF=/etc/mobility-staff
DATA=/var/lib/mobility-staff
UNIT=mobility-staff-enrollment
UNITS=/etc/systemd/system
SOURCE="$REPO/deploy/runtime/staff"
NODE=/opt/mobility-runtime/node/bin/node
stage=BASELINE
[[ "$("$NODE" --version)" == v22.16.0 ]] || fail NODE_VERSION
[[ -d "$STAGING" && ! -L "$STAGING" && "$(stat -c '%U:%a' "$STAGING")" == ubuntu:700 ]] || fail STAGING_CUSTODY
for f in client.json staged.json; do
 [[ -f "$STAGING/$f" && ! -L "$STAGING/$f" && "$(stat -c '%U:%a' "$STAGING/$f")" == ubuntu:600 ]] || fail STAGING_FILE
done
python3 - "$STAGING" <<'PY'
import pathlib,sys,json,uuid,re
p=pathlib.Path(sys.argv[1])
a=json.loads((p/"client.json").read_text());b=json.loads((p/"staged.json").read_text())
assert set(a)=={"ownerSubject","groupId","serviceSubject","clientSecret"}
assert set(b)=={"clientId","groupId","serviceSubject","enabled"} and b["enabled"] is False
assert all(str(uuid.UUID(a[k]))==a[k] for k in ("ownerSubject","groupId","serviceSubject"))
assert str(uuid.UUID(b["clientId"]))==b["clientId"]
assert a["groupId"]==b["groupId"] and a["serviceSubject"]==b["serviceSubject"]
assert re.fullmatch("[a-f0-9]{64}",a["clientSecret"])
PY
echo MOBILITY_STAFF_STAGE_RECEIPT_OK
for u in mobility-private-web.service mobility-connection-proxy.service mobility-owner-session.socket; do
 systemctl is-active --quiet "$u" || fail EXISTING_SERVICE_INACTIVE
done
for s in service socket; do
 [[ "$(systemctl show "$UNIT.$s" -p ActiveState --value)" == inactive ]] || fail STAFF_ALREADY_ACTIVE
done
[[ ! -e "/run/$UNIT.sock" && ! -L "/run/$UNIT.sock" ]] || fail STAFF_SOCKET_PRESENT
echo MOBILITY_STAFF_STAGE_SERVICES_OK
stage=INVENTORY
present=0;total=7
for p in "$APP" "$CONF" "$DATA" "$UNITS/$UNIT.service" "$UNITS/$UNIT.socket"; do
 if [[ -e "$p" || -L "$p" ]]; then echo "PRESENT $p"; present=$((present+1)); else echo "ABSENT $p"; fi
done
if getent passwd mobility-staff >/dev/null; then echo STAFF_USER_PRESENT; present=$((present+1)); else echo STAFF_USER_ABSENT; fi
if getent group mobility-staff-read >/dev/null; then echo STAFF_GROUP_PRESENT; present=$((present+1)); else echo STAFF_GROUP_ABSENT; fi
[[ "$present" == 0 || "$present" == "$total" ]] || fail PARTIAL_STAGE_REVIEW_REQUIRED
stage=DEPENDENCIES
[[ -f "$REPO/package-lock.json" && -d "$REPO/node_modules" && ! -L "$REPO/node_modules" ]] || fail PREPARED_DEPENDENCIES_MISSING
python3 "$REPO/scripts/check-staff-dependency-lock.py" "$REPO" || fail DEPENDENCY_LOCK_MISMATCH
echo MOBILITY_STAFF_DEPENDENCIES_MATCH
[[ -f /etc/mobility-connection/issuer-trust.pem && ! -L /etc/mobility-connection/issuer-trust.pem && "$(stat -c '%U:%G:%a' /etc/mobility-connection/issuer-trust.pem)" == root:root:444 ]] || fail TRUST_CUSTODY
if [[ "$present" == 0 && "$MODE" == plan ]]; then
 echo MOBILITY_STAFF_STAGE_PLAN_CLEAN
 echo NO_CHANGES
 exit 0
fi
if [[ "$present" == 0 ]]; then
 stage=CREATE
 groupadd --system mobility-staff-read
 useradd --system --gid mobility-staff-read --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin mobility-staff
 install -d -o root -g root -m 0755 "$APP" "$APP/app" "$DATA"
 install -d -o root -g root -m 0700 "$CONF"
 install -d -o mobility-staff -g mobility-staff-read -m 0750 "$DATA/members"
 install -d -o mobility-staff -g mobility-staff-read -m 0700 "$DATA/audit"
 cp -a "$REPO/src" "$APP/app/"
 cp -a "$REPO/node_modules" "$APP/app/"
 install -m 0644 "$REPO/package.json" "$REPO/package-lock.json" "$APP/app/"
 chown -hR root:root "$APP"
 chmod -R a+rX,go-w "$APP"
 install -o root -g root -m 0600 "$STAGING/client.json" "$CONF/client.json"
 install -o root -g root -m 0600 /etc/mobility-connection/issuer-trust.pem "$CONF/tls.crt"
 for s in service socket; do
  install -o root -g root -m 0644 "$SOURCE/$UNIT.$s" "$UNITS/$UNIT.$s"
 done
fi
stage=VERIFY
for p in "$APP" "$APP/app" "$DATA"; do
 [[ -d "$p" && ! -L "$p" && "$(stat -c '%U:%G:%a' "$p")" == root:root:755 ]] || fail ROOT_DIRECTORY_CUSTODY
done
[[ -d "$CONF" && ! -L "$CONF" && "$(stat -c '%U:%G:%a' "$CONF")" == root:root:700 ]] || fail CREDENTIAL_DIRECTORY
for p in "$CONF/client.json" "$CONF/tls.crt"; do
 [[ -f "$p" && ! -L "$p" && "$(stat -c '%U:%G:%a' "$p")" == root:root:600 ]] || fail CREDENTIAL_CUSTODY
done
cmp -s "$CONF/client.json" "$STAGING/client.json" || fail CREDENTIAL_MISMATCH
cmp -s "$CONF/tls.crt" /etc/mobility-connection/issuer-trust.pem || fail TRUST_MISMATCH
[[ "$(id -Gn mobility-staff)" == mobility-staff-read ]] || fail STAFF_GROUP_BOUNDARY
for d in members audit; do
 mode=750; [[ "$d" != audit ]] || mode=700
 p="$DATA/$d"
 [[ -d "$p" && ! -L "$p" && "$(stat -c '%U:%G:%a' "$p")" == "mobility-staff:mobility-staff-read:$mode" ]] || fail DATA_CUSTODY
 [[ -z "$(find "$p" -mindepth 1 -maxdepth 1 -print -quit)" ]] || fail EXISTING_STAFF_RECORDS
 runuser -u mobility-staff -- test -w "$p" || fail STAFF_DATA_ACCESS
done
diff -qr "$REPO/src" "$APP/app/src" >/dev/null || fail SOURCE_MISMATCH
cmp -s "$REPO/package-lock.json" "$APP/app/package-lock.json" || fail INSTALLED_LOCK_MISMATCH
cmp -s "$REPO/package.json" "$APP/app/package.json" || fail INSTALLED_PACKAGE_MISMATCH
python3 "$REPO/scripts/check-staff-dependency-lock.py" "$APP/app" || fail INSTALLED_DEPENDENCY_LOCK_MISMATCH
[[ -z "$(find "$APP" -xdev \( ! -user root -o ! -group root -o \( ! -type l -a -perm /022 \) \) -print -quit)" ]] || fail APPLICATION_CUSTODY
for s in service socket; do
 p="$UNITS/$UNIT.$s"
 [[ -f "$p" && ! -L "$p" && "$(stat -c '%U:%G:%a' "$p")" == root:root:644 ]] || fail UNIT_CUSTODY
 cmp -s "$SOURCE/$UNIT.$s" "$p" || fail UNIT_MISMATCH
done
for u in mobility-web mobility-staff; do
 for p in "$CONF/client.json" /etc/mobility-writer/journal-aes256.key /etc/mobility-writer/client.json; do
  if runuser -u "$u" -- test -r "$p"; then fail CREDENTIAL_EXPOSURE; fi
 done
done
runuser -u mobility-staff -- test -r "$APP/app/src/runtime/staff-enrollment-runtime.ts" || fail STAFF_SOURCE_UNREADABLE
(cd "$APP/app"; runuser -u mobility-staff -- "$NODE" --input-type=module -e 'import("zod").then(()=>{}).catch(()=>process.exit(1))')
systemd-analyze verify "$UNITS/$UNIT.service" "$UNITS/$UNIT.socket"
if [[ "$MODE" == apply ]]; then systemctl daemon-reload; fi
for s in service socket; do
 [[ "$(systemctl show "$UNIT.$s" -p ActiveState --value)" == inactive ]] || fail STAFF_ACTIVATION_UNEXPECTED
done
echo MOBILITY_STAFF_RUNTIME_STAGED
echo MOBILITY_STAFF_CREDENTIALS_ISOLATED
echo NO_STAFF_RUNTIME_ACTIVATION
echo NO_STAFF_ACCOUNTS
echo NO_CRM_WRITES
