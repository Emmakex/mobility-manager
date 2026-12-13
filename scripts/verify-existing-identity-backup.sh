#!/usr/bin/env bash
# Owner-operated restore drill from existing encrypted archive. No live restore.
set -Eeuo pipefail
set +x
umask 077
[[ "$(id -u)" != 0 && ( "$#" == 1 || ( "$#" == 2 && ( "$2" == dual || "$2" == enrolled || "$2" == active ) ) ) && "$(node --version)" == v22.16.0 ]] || { echo OPERATOR_NODE22_REQUIRED; exit 1; }
DUAL="${2:-}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fail(){ echo "$1" >&2; exit 1; }
[[ "$1" =~ ^identity\.[A-Za-z0-9]{8}$ ]] || fail INVALID_BACKUP_DIRECTORY_NAME
DIR="$HOME/.mobility-backups/$1"
for p in "$HOME/.mobility-backups" "$DIR"; do
  [[ -d "$p" && ! -L "$p" && "$(stat -c '%u:%a' "$p")" == "$(id -u):700" ]] || fail BACKUP_DIR_INVALID
done
for name in identity.tar.gpg SHA256SUMS; do
  [[ -f "$DIR/$name" && ! -L "$DIR/$name" && "$(stat -c '%u:%a' "$DIR/$name")" == "$(id -u):600" ]] || fail BACKUP_FILE_INVALID
done
[[ "$(stat -c '%s' "$DIR/identity.tar.gpg")" -le 134217728 ]] || fail ARCHIVE_TOO_LARGE
[[ "$(cat "$DIR/SHA256SUMS")" == "$(cd "$DIR" && sha256sum identity.tar.gpg)" ]] || fail BACKUP_HASH_MISMATCH
IDENTITY="$HOME/.mobility-identity-staging"
[[ -d "$IDENTITY" && ! -L "$IDENTITY" && "$(stat -c '%u:%a' "$IDENTITY")" == "$(id -u):700" ]] || fail LIVE_IDENTITY_DIR_INVALID
exec 9>"$IDENTITY/.tls-rotation.lock"
flock -n 9 || fail TLS_MAINTENANCE_BUSY
sudo -n -k true || fail NONINTERACTIVE_SUDO_UNAVAILABLE
[[ "$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)" -ge 4194304 ]] || fail ISSUER_RESTORE_MEMORY_HEADROOM
read -r -s -p "Existing backup passphrase: " PASS </dev/tty; echo
[[ "${#PASS}" -ge 20 ]] || fail INVALID_PASSPHRASE
WORK="$(mktemp -d "$HOME/.mobility-restore-work.XXXXXXXX")"
trap 'unset PASS; rm -rf -- "$WORK"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -m 700 "$WORK/gpg" "$WORK/restore"
export GNUPGHOME="$WORK/gpg"
(ulimit -f 131072; gpg --no-options --batch --no-tty --pinentry-mode loopback --no-symkey-cache --passphrase-fd 3 --decrypt --output "$WORK/decrypted.tar" "$DIR/identity.tar.gpg" 3<<<"$PASS" 2>"$WORK/decrypt.stderr") || fail BACKUP_DECRYPTION_FAILED
unset PASS
python3 - "$WORK" "$DUAL" <<'PY'
import pathlib,sys,tarfile,shutil
w=pathlib.Path(sys.argv[1])
expected={"config.json","realm.json","postgres.env","keycloak.env","tls.crt","tls.key","public-identity.json","identity.dump","runtime.env"}
if sys.argv[2] in ("dual","enrolled","active"): expected.update({"connection-private.json","connection-realm.json","connection-public-identity.json"})
if sys.argv[2] in ("enrolled","active"): expected.add("connection-owner-enrollment.json")
if sys.argv[2]=="active": expected.add("connection-proxy-callback.json")
with tarfile.open(w/"decrypted.tar","r:") as t:
    m=t.getmembers()
    assert len(m)==len(expected) and {x.name for x in m}==expected
    for x in m:
        assert x.isfile() and 0<x.size<=(104857600 if x.name=="identity.dump" else 65536)
        with t.extractfile(x) as s, (w/"restore"/x.name).open("xb") as f: shutil.copyfileobj(s,f)
print("MOBILITY_EXISTING_BACKUP_DECRYPTED_OK")
PY
# Current pinned public identity must match the archive; no archived configuration is applied.
cmp -s "$IDENTITY/public-identity.json" "$WORK/restore/public-identity.json" || fail ARCHIVED_REALM_IDENTITY_DIFFERS
if [[ "$DUAL" == dual || "$DUAL" == enrolled || "$DUAL" == active ]]; then
  cmp -s "$HOME/.mobility-connection-staging/public-identity.json" "$WORK/restore/connection-public-identity.json" || fail ARCHIVED_CONNECTION_IDENTITY_DIFFERS
  bash "$ROOT/scripts/restore-issuer-lab.sh" "$WORK/restore" "$DUAL"
  echo MOBILITY_EXISTING_DUAL_REALM_BACKUP_VERIFIED
else
  bash "$ROOT/scripts/restore-issuer-lab.sh" "$WORK/restore"
fi
echo MOBILITY_EXISTING_BACKUP_FULL_RESTORE_VERIFIED
