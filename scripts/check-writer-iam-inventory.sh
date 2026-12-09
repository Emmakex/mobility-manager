#!/usr/bin/env bash
# Read-only project/ancestor/resource allow-policy inventory. Never enables APIs.
set -Eeuo pipefail
set +x
umask 077
[[ "$#" == 1 && "${MOBILITY_GOOGLE_PROJECT:-}" == kairoseth-mobility-manager ]]
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT=kairoseth-mobility-manager
SA="mobility-crm-writer@$PROJECT.iam.gserviceaccount.com"
WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
bash "$ROOT/google-writer-wif-verify.sh" "$1" --verify-jwks
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
[[ "$NUMBER" =~ ^[0-9]{6,20}$ ]]
gcloud projects get-ancestors "$PROJECT" --format=json > "$WORK/ancestors.json"
python3 "$ROOT/writer_iam_ancestors.py" "$WORK/ancestors.json" "$PROJECT" "$NUMBER" > "$WORK/ancestors"
gcloud projects get-iam-policy "$PROJECT" --format=json > "$WORK/policy-project.json"
while read -r type id; do
  [[ -n "$type" ]] || continue
  case "$type" in
    folder) gcloud resource-manager folders get-iam-policy "$id" --format=json > "$WORK/policy-folder-$id.json";;
    organization) gcloud organizations get-iam-policy "$id" --format=json > "$WORK/policy-organization-$id.json";;
    *) exit 1;;
  esac
done < "$WORK/ancestors"
gcloud iam service-accounts get-iam-policy "$SA" --project="$PROJECT" --format=json > "$WORK/policy-writer-account.json"
echo PROJECT_AND_ANCESTOR_ALLOW_POLICIES_READ
# Do not call an API that is disabled or agree to enable it.
gcloud services list --enabled --project="$PROJECT" --format='value(config.name)' > "$WORK/enabled-apis"
if ! grep -Fxq cloudasset.googleapis.com "$WORK/enabled-apis"; then
  echo CLOUD_ASSET_API_NOT_ENABLED_INVENTORY_INCOMPLETE
  echo NO_CLOUD_CHANGES
  exit 2
fi
gcloud asset search-all-iam-policies --scope="projects/$NUMBER" --project="$PROJECT" --format=json > "$WORK/resource-policies.json"
python3 - "$WORK" <<'PY'
import json,pathlib,sys
w=pathlib.Path(sys.argv[1])
p=[json.loads(f.read_text()) for f in sorted(w.glob("policy-*.json"))]
resources=json.loads((w/"resource-policies.json").read_text())
assert isinstance(resources,list)
for r in resources:
    assert isinstance(r,dict) and isinstance(r.get("policy"),dict)
    p.append(r["policy"])
(w/"inventory.json").write_text(json.dumps(p))
print("PROJECT_RESOURCE_POLICY_RESULTS="+str(len(resources)))
PY
rc=0
python3 "$ROOT/writer_iam_inventory.py" "$NUMBER" "$SA" "$WORK/inventory.json" || rc=$?
echo NO_CLOUD_CHANGES
echo NO_CRM_WRITES
echo EFFECTIVE_IAM_AND_EXTERNAL_RESOURCES_NOT_CERTIFIED
exit "$rc"
