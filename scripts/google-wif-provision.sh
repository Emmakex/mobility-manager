#!/usr/bin/env bash
# Owner-operated Cloud Shell provisioning. Never transfer an issuer secret or JWT.
set -Eeuo pipefail
umask 077
[[ "$#" == 2 && "$1" == "apply" ]] || { echo "Usage: google-wif-provision.sh apply PUBLIC_IDENTITY_JSON"; exit 1; }
: "${MOBILITY_GOOGLE_PROJECT:?Dedicated Google project required}"
PROJECT="$MOBILITY_GOOGLE_PROJECT"
[[ "$PROJECT" =~ ^[a-z][a-z0-9-]{4,29}$ ]]
SA="mobility-crm-reader@$PROJECT.iam.gserviceaccount.com"
POOL="mobility-ovh"
PROVIDER="private-oidc"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
python3 - "$2" "$WORK" <<'PY'
import json,sys,re,base64,pathlib
p=pathlib.Path(sys.argv[1])
if p.stat().st_size>32768: sys.exit("IDENTITY_FILE_TOO_LARGE")
try:
    d=json.loads(p.read_bytes())
    assert set(d)=={"issuer","audience","subject","clientId","jwks"}
    assert d["issuer"]=="https://mobility-issuer.kairoseth.com/realms/mobility-workload"
    assert d["audience"]=="mobility-google-wif" and d["clientId"]=="mobility-workload"
    assert re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}",d["subject"])
    assert set(d["jwks"])=={"keys"}
    keys=d["jwks"]["keys"]
    assert isinstance(keys,list) and 1<=len(keys)<=8
    for k in keys:
        assert set(k)=={"kty","use","alg","kid","n","e"}
        assert (k["kty"],k["use"],k["alg"])==("RSA","sig","RS256")
        assert re.fullmatch(r"[A-Za-z0-9_-]{1,256}",k["kid"])
        assert re.fullmatch(r"[A-Za-z0-9_-]{1,1400}",k["n"]) and re.fullmatch(r"[A-Za-z0-9_-]{1,16}",k["e"])
        n=int.from_bytes(base64.urlsafe_b64decode(k["n"]+"="*(-len(k["n"])%4)),"big")
        e=int.from_bytes(base64.urlsafe_b64decode(k["e"]+"="*(-len(k["e"])%4)),"big")
        assert 2048<=n.bit_length()<=8192 and e>=3 and e%2==1
    assert len({k["kid"] for k in keys})==len(keys)
    out=pathlib.Path(sys.argv[2])
    (out/"jwks.json").write_text(json.dumps(d["jwks"]))
    (out/"subject").write_text(d["subject"])
except Exception:
    sys.exit("PUBLIC_IDENTITY_INVALID")
print("PUBLIC_IDENTITY_VALIDATED")
PY
SUBJECT="$(cat "$WORK/subject")"
ISSUER="https://mobility-issuer.kairoseth.com/realms/mobility-workload"
AUD="mobility-google-wif"
CONDITION="assertion.sub == '$SUBJECT' && assertion.azp == 'mobility-workload' && assertion.iss == '$ISSUER'"
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
[[ "$NUMBER" =~ ^[0-9]{6,20}$ ]]
RESOURCE="projects/$NUMBER/locations/global/workloadIdentityPools/$POOL"
MEMBER="principal://iam.googleapis.com/$RESOURCE/subject/$SUBJECT"
gcloud iam service-accounts describe "$SA" --project="$PROJECT" --format=json |
python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["email"]==sys.argv[1] and not d.get("disabled",False); print("DEDICATED_READER_ACCOUNT_OK")' "$SA"
# Do not adopt or overwrite an existing (including soft-deleted) trust pool.
gcloud iam workload-identity-pools list --project="$PROJECT" --location=global --show-deleted --format=json > "$WORK/pools.json"
python3 - "$WORK/pools.json" "$POOL" <<'PY'
import sys,json
assert all(x["name"].rsplit("/",1)[-1]!=sys.argv[2] for x in json.load(open(sys.argv[1]))), "POOL_ALREADY_EXISTS_REVIEW_REQUIRED"
PY
gcloud services enable sts.googleapis.com iamcredentials.googleapis.com --project="$PROJECT" --quiet
gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT" --location=global --display-name="Mobility OVH" --quiet
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project="$PROJECT" --location=global --workload-identity-pool="$POOL" \
  --display-name="Private Mobility issuer" --issuer-uri="$ISSUER" --allowed-audiences="$AUD" \
  --attribute-mapping="google.subject=assertion.sub" --attribute-condition="$CONDITION" --jwk-json-path="$WORK/jwks.json" --quiet
gcloud iam workload-identity-pools providers describe "$PROVIDER" --project="$PROJECT" --location=global --workload-identity-pool="$POOL" --format=json |
python3 -c 'import json,sys; p=json.load(sys.stdin); assert p["state"]=="ACTIVE" and not p.get("disabled",False); assert p["oidc"]["issuerUri"]==sys.argv[1] and p["oidc"]["allowedAudiences"]==[sys.argv[2]]; assert p["attributeMapping"]=={"google.subject":"assertion.sub"} and p["attributeCondition"]==sys.argv[3]; print("PROVIDER_RESTRICTIONS_VERIFIED")' "$ISSUER" "$AUD" "$CONDITION"
gcloud iam service-accounts add-iam-policy-binding "$SA" --project="$PROJECT" --member="$MEMBER" --role=roles/iam.workloadIdentityUser --condition=None --quiet >/dev/null
gcloud iam service-accounts get-iam-policy "$SA" --project="$PROJECT" --format=json |
python3 -c 'import json,sys; p=json.load(sys.stdin); assert any(b["role"]=="roles/iam.workloadIdentityUser" and sys.argv[1] in b["members"] and not b.get("condition") for b in p.get("bindings",[])); print("EXACT_SUBJECT_GRANT_VERIFIED")' "$MEMBER"
echo "MOBILITY_CRM_FEDERATION_AUDIENCE=//iam.googleapis.com/$RESOURCE/providers/$PROVIDER"
echo "MOBILITY_WIF_CONFIGURED"
echo "NO_GOOGLE_SERVICE_ACCOUNT_KEYS_CREATED"
echo "NO_CRM_WRITES"
