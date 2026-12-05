#!/usr/bin/env bash
# Disposable CI-only realm, never use production Keycloak.
set -Eeuo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1
[[ "$(node --version)" == v22.16.0 ]] || exit 1
WORK="$(mktemp -d)"
export MOBILITY_CONNECTION_LAB_DIR="$WORK"
NAME="mobility-connection-ci-$(openssl rand -hex 8)"
PID=""
cleanup(){
  if [[ -n "$PID" ]]; then kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; fi
  docker rm -fv "$NAME" >/dev/null 2>&1 || true
  rm -rf -- "$WORK"
}
trap cleanup EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout "$WORK/tls.key" -out "$WORK/tls.crt" >/dev/null 2>&1
python3 scripts/connection-lab.py prepare
chmod 755 "$WORK"
chmod 644 "$WORK/tls.key" "$WORK/tls.crt" "$WORK/realm.json"
docker run -d --name "$NAME" -p 127.0.0.1:18445:8443 \
  -v "$WORK/realm.json:/opt/keycloak/data/import/realm.json:ro" \
  -v "$WORK/tls.crt:/lab/tls.crt:ro" -v "$WORK/tls.key:/lab/tls.key:ro" \
  quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3 \
  start-dev --import-realm --features=resource-indicators --hostname=https://localhost:18443 --https-certificate-file=/lab/tls.crt --https-certificate-key-file=/lab/tls.key >/dev/null
node --experimental-strip-types scripts/connection-edge-lab.ts &
PID=$!
READY=0
for i in $(seq 1 90); do
  if curl -q --noproxy '*' --silent --fail --max-time 2 --cacert "$WORK/tls.crt" https://localhost:18443/realms/mobility-connection/.well-known/openid-configuration >/dev/null; then READY=1; break; fi
  sleep 2
done
[[ "$READY" == 1 ]] || { echo MOBILITY_CONNECTION_ISSUER_NOT_READY; exit 1; }
NODE_EXTRA_CA_CERTS="$WORK/tls.crt" python3 scripts/connection-lab.py verify
echo MOBILITY_CONNECTION_OAUTH_LAB_OK
