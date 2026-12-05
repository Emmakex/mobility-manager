#!/usr/bin/env bash
# CI-only. Existing private identity is synthetic and disposable in this job.
set -Eeuo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1
[[ "$(node --version)" == v22.16.0 ]] || exit 1
export MOBILITY_IDENTITY_DIR="$HOME/.mobility-identity-staging"
[[ ! -e "$MOBILITY_IDENTITY_DIR" && ! -L "$MOBILITY_IDENTITY_DIR" ]] || exit 1
WORK="$(mktemp -d)"
export MOBILITY_CONNECTION_LAB_DIR="$WORK"
export MOBILITY_CONNECTION_PERSISTENT_LAB=1
COMPOSE=(docker compose -p mobility-identity-staging -f deploy/identity/compose.yml -f deploy/identity/compose.boot.yml -f deploy/identity/compose.connection-lab.yml)
PID=""
OWN_STACK=0
cleanup(){
  local rc=$?
  trap - EXIT
  if [[ -n "$PID" ]]; then kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; fi
  if [[ "$OWN_STACK" == 1 ]]; then "${COMPOSE[@]}" down --volumes >/dev/null 2>&1 || { echo MOBILITY_CONNECTION_LAB_CLEANUP_FAILED >&2; rc=1; }; fi
  rm -rf -- "$WORK"
  exit "$rc"
}
trap cleanup EXIT
[[ -z "$(docker ps -aq --filter label=com.docker.compose.project=mobility-identity-staging)" ]] || exit 1
[[ -z "$(docker volume ls -q --filter label=com.docker.compose.project=mobility-identity-staging)" ]] || exit 1
[[ -z "$(docker network ls -q --filter label=com.docker.compose.project=mobility-identity-staging)" ]] || exit 1
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout "$WORK/tls.key" -out "$WORK/tls.crt" >/dev/null 2>&1
python3 scripts/connection-lab.py prepare
chmod 755 "$WORK"
chmod 644 "$WORK/realm.json"
OWN_STACK=1
bash scripts/identity-private.sh install
sha256sum "$MOBILITY_IDENTITY_DIR/public-identity.json" > "$WORK/workload.sha256"
"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" up -d --force-recreate keycloak
bash scripts/identity-private.sh check
sha256sum -c "$WORK/workload.sha256" >/dev/null
echo MOBILITY_ORIGINAL_WORKLOAD_IDENTITY_PRESERVED
DB="$("${COMPOSE[@]}" ps -q postgres)"
[[ -n "$DB" ]] || exit 1
node --experimental-strip-types scripts/connection-edge-lab.ts &
PID=$!
verify(){
  local ready=0
  for i in $(seq 1 90); do
    if curl -q --noproxy '*' --silent --fail --max-time 2 --cacert "$WORK/tls.crt" https://localhost:18443/realms/mobility-connection/.well-known/openid-configuration >/dev/null; then ready=1; break; fi
    sleep 2
  done
  [[ "$ready" == 1 ]] || { echo MOBILITY_CONNECTION_ISSUER_NOT_READY; exit 1; }
  NODE_EXTRA_CA_CERTS="$WORK/tls.crt" python3 scripts/connection-lab.py verify
}
verify
"${COMPOSE[@]}" up -d --no-deps --force-recreate keycloak
bash scripts/identity-private.sh check
sha256sum -c "$WORK/workload.sha256" >/dev/null
verify
for realm in mobility-workload mobility-connection; do
  [[ "$(docker exec "$DB" psql -X -Atqc "SELECT count(*) FROM realm WHERE name='$realm';" -U mobilityidentity -d mobilityidentity)" == 1 ]] || exit 1
done
for service in keycloak postgres; do
  cid="$("${COMPOSE[@]}" ps -q "$service")"
  [[ "$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$cid")" == unless-stopped ]] || exit 1
done
[[ "$(docker port "$("${COMPOSE[@]}" ps -q keycloak)" 8443/tcp)" == 127.0.0.1:18446 ]] || exit 1
echo MOBILITY_DUAL_REALM_PERSISTENCE_OK
echo NO_PRODUCTION_CHANGES
