#!/usr/bin/env bash
# Writer staging only. No IAM grants, Sheets access, tokens or key creation.
# Owner-operated; plan is read-only.
set -Eeuo pipefail
umask 077
set +x
[[ "$#" == 2 && ( "$1" == plan || "$1" == apply ) ]] || { echo "Usage: google-writer-wif-provision.sh plan|apply PUBLIC_WRITER_IDENTITY_JSON"; exit 1; }
MODE="$1"
: "${MOBILITY_GOOGLE_PROJECT:?Dedicated Google project required}"
PROJECT="$MOBILITY_GOOGLE_PROJECT"
[[ "$PROJECT" =~ ^[a-z][a-z0-9-]{4,29}$ ]]
SA="mobility-crm-writer@$PROJECT.iam.gserviceaccount.com"
POOL="mobility-writer"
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
    assert d["audience"]=="mobility-google-wif-writer" and d["clientId"]=="mobility-writer-workload"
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
AUD="mobility-google-wif-writer"
CONDITION="assertion.sub == '$SUBJECT' && assertion.azp == 'mobility-writer-workload' && assertion.iss == '$ISSUER'"
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
[[ "$NUMBER" =~ ^[0-9]{6,20}$ ]]
RESOURCE="projects/$NUMBER/locations/global/workloadIdentityPools/$POOL"
# Confirm the existing reader trust, and distinct subject, before any mutation.
gcloud iam workload-identity-pools providers describe private-oidc --project="$PROJECT" --location=global --workload-identity-pool=mobility-ovh --format=json > "$WORK/reader.json"
python3 - "$WORK/reader.json" "$ISSUER" "$SUBJECT" <<'PY'
import json,re,sys
d=json.load(open(sys.argv[1]))
assert d["state"]=="ACTIVE" and not d.get("disabled",False)
assert d["oidc"]["issuerUri"]==sys.argv[2] and d["oidc"]["allowedAudiences"]==["mobility-google-wif"]
assert d["attributeMapping"]=={"google.subject":"assertion.sub"}
m=re.fullmatch(r"assertion.sub == '([a-f0-9-]{36})' && assertion.azp == 'mobility-workload' && assertion.iss == '([^']+)'",d["attributeCondition"])
assert m and m[1]!=sys.argv[3] and m[2]==sys.argv[2]
print("READER_TRUST_AND_DISTINCT_SUBJECT_OK")
PY
gcloud iam service-accounts list --project="$PROJECT" --format=json > "$WORK/accounts.json"
gcloud iam workload-identity-pools list --project="$PROJECT" --location=global --show-deleted --format=json > "$WORK/pools.json"
gcloud projects get-iam-policy "$PROJECT" --format=json > "$WORK/project-policy.json"
python3 - "$WORK" "$SA" "$POOL" <<'PY'
import json,pathlib,sys
w=pathlib.Path(sys.argv[1]); sa,pool=sys.argv[2:]
assert all(x.get("email")!=sa for x in json.loads((w/"accounts.json").read_text())), "WRITER_ACCOUNT_EXISTS_REVIEW_REQUIRED"
assert all(x["name"].rsplit("/",1)[-1]!=pool for x in json.loads((w/"pools.json").read_text())), "WRITER_POOL_EXISTS_REVIEW_REQUIRED"
assert all("serviceAccount:"+sa not in b.get("members",[]) for b in json.loads((w/"project-policy.json").read_text()).get("bindings",[])), "WRITER_PROJECT_GRANT_EXISTS"
print("WRITER_RESOURCE_PREFLIGHT_OK")
PY
if [[ "$MODE" == plan ]]; then
  echo MOBILITY_WRITER_CLOUD_PLAN_OK
  echo NO_CLOUD_CHANGES
  exit 0
fi
# Explicit apply creates only new resources. On partial failure retain for review;
# never adopt, overwrite or silently delete resources on retry.
gcloud iam service-accounts create mobility-crm-writer --project="$PROJECT" --display-name="Mobility CRM writer (disabled staging)" --quiet >/dev/null
gcloud iam service-accounts disable "$SA" --project="$PROJECT" --quiet >/dev/null
gcloud iam workload-identity-pools create "$POOL" --project="$PROJECT" --location=global --display-name="Mobility writer staging" --quiet >/dev/null
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project="$PROJECT" --location=global --workload-identity-pool="$POOL" \
  --display-name="Disabled writer issuer" --disabled --issuer-uri="$ISSUER" --allowed-audiences="$AUD" \
  --attribute-mapping="google.subject=assertion.sub" --attribute-condition="$CONDITION" --jwk-json-path="$WORK/jwks.json" --quiet >/dev/null
gcloud iam service-accounts describe "$SA" --project="$PROJECT" --format=json > "$WORK/writer-account.json"
gcloud iam service-accounts get-iam-policy "$SA" --project="$PROJECT" --format=json > "$WORK/writer-policy.json"
gcloud iam workload-identity-pools providers describe "$PROVIDER" --project="$PROJECT" --location=global --workload-identity-pool="$POOL" --format=json > "$WORK/writer-provider.json"
gcloud iam workload-identity-pools providers describe private-oidc --project="$PROJECT" --location=global --workload-identity-pool=mobility-ovh --format=json > "$WORK/reader-after.json"
python3 - "$WORK" "$SA" "$ISSUER" "$AUD" "$CONDITION" <<'PY'
import json,pathlib,sys
w=pathlib.Path(sys.argv[1]); sa,issuer,aud,condition=sys.argv[2:]
def load(name): return json.loads((w/name).read_text())
a=load("writer-account.json"); p=load("writer-provider.json")
assert a["email"]==sa and a.get("disabled") is True
assert not load("writer-policy.json").get("bindings")
assert p["state"]=="ACTIVE" and p.get("disabled") is True
assert p["oidc"]["issuerUri"]==issuer and p["oidc"]["allowedAudiences"]==[aud]
assert p["attributeMapping"]=={"google.subject":"assertion.sub"} and p["attributeCondition"]==condition
assert load("reader.json")==load("reader-after.json")
print("MOBILITY_WRITER_CLOUD_DISABLED_OK")
print("NO_WRITER_IAM_BINDINGS")
print("READER_TRUST_UNCHANGED")
PY
echo NO_CRM_WRITES
echo NO_GOOGLE_SERVICE_ACCOUNT_KEYS_CREATED
