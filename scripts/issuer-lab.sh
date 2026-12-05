#!/usr/bin/env bash
# Disposable GitHub-hosted CI lab ONLY. No OVH, no Google, no real identities.
set -Eeuo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || { echo CI_ONLY; exit 1; }
IMAGE="quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3"
WORK="$(mktemp -d)"
NAME="mobility-issuer-lab-$(openssl rand -hex 8)"
CID=""
cleanup() {
  local rc=$?
  trap - EXIT
  if [[ -n "$CID" ]]; then docker rm -f "$CID" >/dev/null 2>&1 || true; fi
  rm -rf -- "$WORK"
  exit "$rc"
}
trap cleanup EXIT
export WORK
node --input-type=module <<'JS'
import {randomBytes} from "node:crypto";
import {writeFileSync} from "node:fs";
const dir=process.env.WORK;
const secret=()=>randomBytes(32).toString("hex");
const config={clientSecret:secret(),adminPassword:secret(),adminUser:"lab-admin",clientId:"mobility-workload",audience:"mobility-google-wif",issuer:"https://mobility-issuer.invalid/realms/mobility-workload"};
const realm={realm:"mobility-workload",enabled:true,registrationAllowed:false,accessTokenLifespan:300,clients:[{
  clientId:config.clientId,enabled:true,protocol:"openid-connect",publicClient:false,clientAuthenticatorType:"client-secret",secret:config.clientSecret,
  serviceAccountsEnabled:true,standardFlowEnabled:false,directAccessGrantsEnabled:false,implicitFlowEnabled:false,fullScopeAllowed:false,
  defaultClientScopes:[],optionalClientScopes:[],protocolMappers:[
    {name:"subject",protocol:"openid-connect",protocolMapper:"oidc-sub-mapper",config:{"access.token.claim":"true","introspection.token.claim":"true"}},
    {name:"google-audience",protocol:"openid-connect",protocolMapper:"oidc-audience-mapper",config:{"included.custom.audience":config.audience,"access.token.claim":"true","id.token.claim":"false","introspection.token.claim":"true"}}
  ]
}]};
writeFileSync(dir+"/config.json",JSON.stringify(config),{mode:0o600});
writeFileSync(dir+"/realm.json",JSON.stringify(realm),{mode:0o600});
writeFileSync(dir+"/keycloak.env","KC_BOOTSTRAP_ADMIN_USERNAME="+config.adminUser+"\nKC_BOOTSTRAP_ADMIN_PASSWORD="+config.adminPassword+"\n",{mode:0o600});
JS
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" -keyout "$WORK/tls.key" -out "$WORK/tls.crt" >/dev/null 2>&1
# Only synthetic import and lab certificate, inside an owner-only temp directory.
chmod 644 "$WORK/realm.json" "$WORK/tls.crt" "$WORK/tls.key"
docker pull "$IMAGE" >/dev/null
CID="$(docker run --detach --rm --name "$NAME" --memory=2g --cpus=2 --publish 127.0.0.1::8443 --env-file "$WORK/keycloak.env" \
  --mount "type=bind,src=$WORK/realm.json,dst=/opt/keycloak/data/import/realm.json,readonly" \
  --mount "type=bind,src=$WORK/tls.crt,dst=/lab/tls.crt,readonly" \
  --mount "type=bind,src=$WORK/tls.key,dst=/lab/tls.key,readonly" \
  "$IMAGE" start-dev --import-realm --hostname=https://mobility-issuer.invalid \
  --https-certificate-file=/lab/tls.crt --https-certificate-key-file=/lab/tls.key)"
PORT="$(docker port "$CID" 8443/tcp | sed -n 's/^127\.0\.0\.1://p')"
[[ "$PORT" =~ ^[0-9]+$ ]]
export MOBILITY_LAB_PORT="$PORT"
READY=0
for attempt in $(seq 1 90); do
  if curl --silent --fail --cacert "$WORK/tls.crt" --connect-timeout 2 --max-time 4 --output /dev/null "https://127.0.0.1:$PORT/realms/mobility-workload/.well-known/openid-configuration"; then READY=1; break; fi
  sleep 2
done
[[ "$READY" == 1 ]] || { echo ISSUER_LAB_STARTUP_FAILED; exit 1; }
node scripts/issuer-lab-check.mjs
