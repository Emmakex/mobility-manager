#!/usr/bin/env bash
# Same import implementation with isolated hosted CI credentials and containers.
set -Eeuo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1
export MOBILITY_IDENTITY_DIR="$HOME/.mobility-identity-staging"
export MOBILITY_CONNECTION_DIR="$HOME/.mobility-connection-staging"
for d in "$MOBILITY_IDENTITY_DIR" "$MOBILITY_CONNECTION_DIR"; do
  [[ ! -e "$d" && ! -L "$d" ]] || exit 1
done
PROJECT=mobility-identity-staging
[[ -z "$(docker ps -aq --filter "label=com.docker.compose.project=$PROJECT")" ]] || exit 1
[[ -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT")" ]] || exit 1
[[ -z "$(docker network ls -q --filter "label=com.docker.compose.project=$PROJECT")" ]] || exit 1
BASE=(docker compose -p "$PROJECT" -f deploy/identity/compose.yml -f deploy/identity/compose.boot.yml)
COMPOSE=("${BASE[@]}" -f deploy/identity/compose.connection.yml)
cleanup(){ "${COMPOSE[@]}" down --volumes >/dev/null 2>&1 || true; }
trap cleanup EXIT
mkdir -m 700 "$MOBILITY_CONNECTION_DIR"
PYTHONPATH=scripts python3 - <<'PY'
from pathlib import Path
from connection_realm_config import write_package,STABLE_CALLBACK
write_package(Path.home()/".mobility-connection-staging",STABLE_CALLBACK)
PY
bash scripts/identity-private.sh install
for s in postgres keycloak; do docker update --restart=unless-stopped "$("${BASE[@]}" ps -q "$s")" >/dev/null; done
bash scripts/import-private-connection-realm.sh lab
# Exact actual public-shaped issuer and disabled owner survive recreation.
"${COMPOSE[@]}" up -d --no-deps --force-recreate keycloak
bash scripts/identity-private.sh check
python3 scripts/check-private-connection-realm.py live
echo MOBILITY_PRODUCTION_SHAPED_PRIVATE_IMPORT_LAB_OK
# Legacy archive must now refuse an incomplete workload-only snapshot.
if bash scripts/backup-private-identity.sh lab >"$HOME/.mobility-legacy-backup-test.log" 2>&1; then
  echo LEGACY_BACKUP_ACCEPTED_DUAL_REALM >&2
  exit 1
fi
grep -Fx DUAL_BACKUP_REQUIRED "$HOME/.mobility-legacy-backup-test.log"
bash scripts/backup-private-identity.sh lab dual
echo MOBILITY_DUAL_REALM_ENCRYPTED_RECOVERY_LAB_OK

# Test the real proxy, fixed-port status gateway and isolated production-shaped Keycloak.
node --experimental-strip-types scripts/check-real-connection-proxy.ts
# The real enrollment lab leaves the disposable owner disabled and logged out.
# Verify the new encrypted recovery format only after enrollment, not against the original fixture.
if bash scripts/backup-private-identity.sh lab dual >"$HOME/.mobility-pre-enrollment-backup-test.log" 2>&1; then
  echo LEGACY_BACKUP_ACCEPTED_ENROLLED_OWNER >&2
  exit 1
fi
grep -Fx MOBILITY_PRIVATE_CONNECTION_CHECK_FAILED_STAGE=ADMIN_READ "$HOME/.mobility-pre-enrollment-backup-test.log"
bash scripts/backup-private-identity.sh lab enrolled
echo MOBILITY_POST_ENROLLMENT_RECOVERY_LAB_OK
# Exercise the active-owner format without changing any production account.
python3 scripts/toggle-enrolled-owner-lab.py enable
bash scripts/backup-private-identity.sh lab active
python3 scripts/toggle-enrolled-owner-lab.py disable
# Run permission mutation checks only after the existing recovery lab, on disposable CI infrastructure.
python3 scripts/check-staff-delegation-lab.py
