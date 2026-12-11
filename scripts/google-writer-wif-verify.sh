#!/usr/bin/env bash
# Read-only verification of the already-created disabled writer resources.
set -Eeuo pipefail
umask 077
set +x
[[ "$#" == 1 || ( "$#" == 2 && "$2" == --verify-jwks ) ]] || { echo "Usage: google-writer-wif-verify.sh PUBLIC_WRITER_IDENTITY_JSON [--verify-jwks]"; exit 1; }
VERIFY_JWKS=0
if [[ "$#" == 2 ]]; then VERIFY_JWKS=1; fi
: "${MOBILITY_GOOGLE_PROJECT:?Dedicated Google project required}"
PROJECT="$MOBILITY_GOOGLE_PROJECT"
[[ "$PROJECT" =~ ^[a-z][a-z0-9-]{4,29}$ ]]
SA="mobility-crm-writer@$PROJECT.iam.gserviceaccount.com"
POOL="mobility-writer"
PROVIDER="private-oidc"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
python3 - "$1" "$WORK" <<'PY'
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
echo "=== EXISTING WRITER ACCOUNT ==="
gcloud iam service-accounts describe "$SA" --project="$PROJECT" --format=json > "$WORK/writer-account.json"
gcloud iam service-accounts get-iam-policy "$SA" --project="$PROJECT" --format=json > "$WORK/writer-policy.json"
gcloud iam service-accounts keys list --iam-account="$SA" --project="$PROJECT" --managed-by=user --format=json > "$WORK/writer-keys.json"
gcloud projects get-iam-policy "$PROJECT" --format=json > "$WORK/project-policy.json"
python3 - "$WORK" "$SA" <<'PY'
import json,pathlib,sys
w=pathlib.Path(sys.argv[1]); sa=sys.argv[2]
def load(name):return json.loads((w/name).read_text())
a=load("writer-account.json")
assert a["email"]==sa and a.get("disabled") is True
assert not load("writer-policy.json").get("bindings")
assert load("writer-keys.json")==[]
assert all("serviceAccount:"+sa not in b.get("members",[]) for b in load("project-policy.json").get("bindings",[]))
print("WRITER_ACCOUNT_DISABLED")
print("NO_DIRECT_WRITER_IAM_BINDINGS")
print("NO_USER_MANAGED_WRITER_KEYS")
PY
echo "=== EXISTING WRITER POOL AND PROVIDER ==="
gcloud iam workload-identity-pools describe "$POOL" --project="$PROJECT" --location=global --format=json > "$WORK/writer-pool.json"
python3 - "$WORK/writer-pool.json" "$RESOURCE" <<'PY'
import json,sys
p=json.load(open(sys.argv[1]))
assert p["name"]==sys.argv[2] and p["state"]=="ACTIVE"
assert p.get("disabled",False) is False, "WRITER_POOL_DISABLED_OR_INVALID"
print("WRITER_POOL_PRESENT")
print("WRITER_POOL_ENABLED")
PY
gcloud iam workload-identity-pools providers list --project="$PROJECT" --location=global --workload-identity-pool="$POOL" --show-deleted --format=json > "$WORK/providers.json"
python3 - "$WORK/providers.json" "$RESOURCE/providers/$PROVIDER" <<'PY'
import json,sys
p=json.load(open(sys.argv[1]))
print("WRITER_PROVIDER_COUNT="+str(len(p)))
assert len(p)==1 and p[0]["name"]==sys.argv[2], "WRITER_PROVIDER_LIST_MISMATCH"
print("WRITER_PROVIDER_LIST_MATCH")
PY
gcloud iam workload-identity-pools providers describe "$PROVIDER" --project="$PROJECT" --location=global --workload-identity-pool="$POOL" --format=json > "$WORK/writer-provider.json"
python3 - "$WORK/writer-provider.json" "$RESOURCE/providers/$PROVIDER" "$ISSUER" "$AUD" "$CONDITION" <<'PY'
import json,sys
p=json.load(open(sys.argv[1]))
assert p["name"]==sys.argv[2] and p["state"]=="ACTIVE" and p.get("disabled") is True
assert p["oidc"]["issuerUri"]==sys.argv[3] and p["oidc"]["allowedAudiences"]==[sys.argv[4]]
assert p["attributeMapping"]=={"google.subject":"assertion.sub"} and p["attributeCondition"]==sys.argv[5]
print("WRITER_PROVIDER_DISABLED_AND_RESTRICTED")
PY
if [[ "$VERIFY_JWKS" == 1 ]]; then
  python3 - "$WORK/writer-provider.json" "$WORK/jwks.json" <<'PY'
import json,sys
provider=json.load(open(sys.argv[1]))
expected=json.load(open(sys.argv[2]))
raw=provider["oidc"].get("jwksJson")
if not isinstance(raw,str) or not raw or len(raw)>32768:
    sys.exit("WRITER_CLOUD_JWKS_NOT_RETURNED")
try:
    actual=json.loads(raw)
    assert set(actual)=={"keys"} and isinstance(actual["keys"],list)
    assert sorted(actual["keys"],key=lambda k:k["kid"])==sorted(expected["keys"],key=lambda k:k["kid"])
except Exception:
    sys.exit("WRITER_CLOUD_JWKS_MISMATCH")
print("WRITER_CLOUD_JWKS_MATCH")
PY
fi
echo MOBILITY_WRITER_CLOUD_DISABLED_OK
echo NO_CLOUD_CHANGES
echo NO_CRM_WRITES
