#!/usr/bin/env bash
# Private Cloud Shell smoke test. Never output a credential or workbook contents.
set -Eeuo pipefail
umask 077
: "${MOBILITY_CRM_WORKBOOK_ID:?Configure workbook ID privately}"
: "${MOBILITY_GOOGLE_PROJECT:?Configure dedicated project}"
: "${MOBILITY_GOOGLE_SERVICE_ACCOUNT:?Configure dedicated service account email}"
PROJECT="$MOBILITY_GOOGLE_PROJECT"
SA="$MOBILITY_GOOGLE_SERVICE_ACCOUNT"
[[ "$SA" == "mobility-crm-reader@${PROJECT}.iam.gserviceaccount.com" ]]
[[ "$(node --version)" == "v22.16.0" ]]
ACCOUNT="$(gcloud auth list --filter=status:ACTIVE --format='value(account)')"
[[ "$ACCOUNT" == *@* && "$ACCOUNT" != *.gserviceaccount.com && "$ACCOUNT" != *$'\n'* ]]
WORK="$(mktemp -d)"
GRANTED=0
cleanup() {
  local rc=$?
  trap - EXIT
  if [[ "$GRANTED" == "1" ]]; then
    if gcloud iam service-accounts remove-iam-policy-binding "$SA" --project="$PROJECT" --member="user:$ACCOUNT" --role="roles/iam.serviceAccountTokenCreator" --condition="$CONDITION" --quiet >/dev/null; then
      echo TEMPORARY_IAM_PERMISSION_REMOVED
    else
      echo IAM_CLEANUP_REQUIRES_REVIEW >&2
      rc=1
    fi
  fi
  rm -rf -- "$WORK"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
export MOBILITY_CRM_TOKEN_FILE="$WORK/token"
unset MOBILITY_CRM_SERVICE_ACCOUNT_FILE
EXPIRY="$(date -u -d '+30 minutes' +%Y-%m-%dT%H:%M:%SZ)"
CONDITION="expression=request.time < timestamp(\"$EXPIRY\"),title=mobility-live-$(date +%s)-$$"
gcloud iam service-accounts add-iam-policy-binding "$SA" --project="$PROJECT" --member="user:$ACCOUNT" --role="roles/iam.serviceAccountTokenCreator" --condition="$CONDITION" --quiet >/dev/null
GRANTED=1
export PROJECT SA ACCOUNT
python3 <<'PY'
import os, json, subprocess, urllib.request, urllib.error, time
access = subprocess.check_output(["gcloud","auth","print-access-token","--account",os.environ["ACCOUNT"],"--project",os.environ["PROJECT"],"--quiet"],text=True).strip()
url = "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" + os.environ["SA"] + ":generateAccessToken"
payload = json.dumps({"scope":["https://www.googleapis.com/auth/spreadsheets.readonly"],"lifetime":"600s"}).encode()
request = urllib.request.Request(url, data=payload, headers={"Authorization":"Bearer "+access,"Content-Type":"application/json"},method="POST")
for attempt in range(17):
    try:
        with urllib.request.urlopen(request,timeout=30) as response:
            result = json.load(response)
        token = result.get("accessToken")
        if not token:
            raise SystemExit("INVALID_TOKEN_RESPONSE")
        with open(os.environ["MOBILITY_CRM_TOKEN_FILE"],"x") as f:
            f.write(token)
        print("READONLY_TOKEN_READY",flush=True)
        break
    except urllib.error.HTTPError as error:
        try:
            details=json.loads(error.read()).get("error",{})
        except ValueError:
            details={}
        reasons=[d.get("reason") for d in details.get("details",[]) if isinstance(d,dict)]
        print("ATTEMPT:",attempt+1,"HTTP:",error.code,"IAM_PERMISSION_DENIED:","IAM_PERMISSION_DENIED" in reasons,flush=True)
        if error.code==403 and "IAM_PERMISSION_DENIED" in reasons and attempt<16:
            time.sleep(30)
            continue
        raise SystemExit("TOKEN_GENERATION_FAILED")
PY
npm run check:sheets
echo MOBILITY_CRM_LIVE_READ_OK
echo NO_PERMANENT_KEYS_CREATED
echo NO_CRM_WRITES
