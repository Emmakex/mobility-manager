#!/usr/bin/env bash
# Live-cloud-window candidate. Do not execute live until the complete local/Drive
# controllers are deployed, reviewed and separately approved. No Sheets API calls.
# Account-only pilot remains unchanged. This shell is not independent cloud rollback.
set -Eeuo pipefail
set +x
umask 077
[[ "$#" == 2 && ( "$1" == plan || "$1" == close || "$1" == --authorize-live-cloud-window ) ]]
[[ "${MOBILITY_GOOGLE_PROJECT:-}" == kairoseth-mobility-manager ]]
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT=kairoseth-mobility-manager
SA="mobility-crm-writer@$PROJECT.iam.gserviceaccount.com"
IDENTITY="$2"
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
PROVIDER=(iam workload-identity-pools providers)
FLAGS=(--project="$PROJECT" --location=global --workload-identity-pool=mobility-writer)
WORK="$(mktemp -d)"
armed=0
WAIT_PID=""
readonly GRANT_SECONDS=1200 PROPAGATION_SECONDS=480 WINDOW_SECONDS=360 MIN_OPEN_REMAINING=600 MIN_HANDOFF_SECONDS=210 JWT_MARGIN=300
read_policy(){
  gcloud iam service-accounts get-iam-policy "$SA" --project="$PROJECT" --format=json > "$WORK/current.json"
}
set_policy(){
  gcloud iam service-accounts set-iam-policy "$SA" "$1" --project="$PROJECT" --quiet >/dev/null
}
read_provider(){
  gcloud "${PROVIDER[@]}" describe private-oidc "${FLAGS[@]}" --format=json
}
read_number(){
  NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" || return 1
  [[ "$NUMBER" =~ ^[0-9]{6,20}$ ]]
}
verify_account_disabled(){
  gcloud iam service-accounts describe "$SA" --project="$PROJECT" --format=json |
    python3 -c 'import json,sys; p=json.load(sys.stdin); assert p["email"]==sys.argv[1] and p.get("disabled") is True' "$SA"
}
close_window(){
  local ok=1
  # Attempt both disable operations independently. Do not rely on trap alone.
  gcloud "${PROVIDER[@]}" update-oidc private-oidc "${FLAGS[@]}" --disabled --quiet >/dev/null || ok=0
  gcloud iam service-accounts disable "$SA" --project="$PROJECT" --quiet >/dev/null || ok=0
  verify_account_disabled || ok=0
  if [[ "$ok" != 1 ]]; then
    echo ACCOUNT_DISABLE_STATE_UNCERTAIN >&2
  else
    echo ACCOUNT_AND_PROVIDER_DISABLE_REQUESTS_COMPLETED
  fi
  [[ -f "$IDENTITY" && ! -L "$IDENTITY" ]] || return 1
  read_number || return 1
  read_policy || return 1
  python3 "$ROOT/cloud_account_policy.py" restore "$IDENTITY" "$NUMBER" "$WORK/current.json" > "$WORK/restore.json" || return 1
  if [[ "$(cat "$WORK/restore.json")" != null ]]; then
    set_policy "$WORK/restore.json" || return 1
  fi
  read_policy || return 1
  python3 "$ROOT/cloud_account_policy.py" restore "$IDENTITY" "$NUMBER" "$WORK/current.json" > "$WORK/check.json" || return 1
  [[ "$(cat "$WORK/check.json")" == null ]] || return 1
  echo ACCOUNT_TEMPORARY_GRANT_ABSENT
  # Revoke the recognized binding even if a disable request failed. Never
  # restore the wider baseline provider condition while closure is uncertain.
  [[ "$ok" == 1 ]] || return 1
  # Existing close restores the provider condition only after disable and
  # reruns the original disabled-account/provider/keys/reader verifier.
  bash "$ROOT/cloud-sts-window.sh" close "$IDENTITY" || return 1
  echo CLOUD_ACCOUNT_WINDOW_CLOSED
}
cleanup(){
  local rc=$?
  trap - EXIT INT TERM HUP
  if [[ -n "$WAIT_PID" ]]; then
    kill "$WAIT_PID" 2>/dev/null || true
    wait "$WAIT_PID" 2>/dev/null || true
  fi
  if [[ "$armed" == 1 ]]; then
    if ! close_window; then
      echo CLOUD_ACCOUNT_MANUAL_CLOSE_REQUIRED >&2
      rc=1
    fi
  fi
  rm -rf -- "$WORK"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
if [[ "$1" == close ]]; then
  close_window
  exit
fi
[[ -f "$IDENTITY" && ! -L "$IDENTITY" ]]
exec 8>"$HOME/.mobility-sts-window.lock"
flock -n 8
bash "$ROOT/google-writer-wif-verify.sh" "$IDENTITY" --verify-jwks
read_number
read_policy
# Plan checks an empty direct policy with an etag. Never print identities.
CUTOFF="$(( $(date +%s) + GRANT_SECONDS ))"
UTC="$(date -u -d "@$CUTOFF" +%Y-%m-%dT%H:%M:%SZ)"
python3 "$ROOT/cloud_account_policy.py" plan "$IDENTITY" "$NUMBER" "$WORK/current.json" "$UTC" > "$WORK/grant.json"
echo ACCOUNT_EXACT_SUBJECT_CONDITIONAL_POLICY_PLAN_OK
echo "WRITER_PROJECT_NUMBER=$NUMBER"
if [[ "$1" == plan ]]; then
  echo "ACCOUNT_GRANT_MAX_SECONDS=$GRANT_SECONDS"
  echo "ACCOUNT_PROPAGATION_WAIT_SECONDS=$PROPAGATION_SECONDS"
  echo "ACCOUNT_ACTIVATION_MAX_SECONDS=$WINDOW_SECONDS"
  echo LIVE_CLOUD_WINDOW_PLAN_OK
  echo NO_CLOUD_CHANGES
  exit
fi
[[ -t 0 && -t 1 ]]
# Re-confirm this scope at execution time; not a substitute for reviewed evidence.
read -r -p "Type LIVE-CLOUD-STAGED to confirm the bounded grant and fresh access review: " consent
[[ "$consent" == LIVE-CLOUD-STAGED ]]
# Re-read baseline after confirmation, and start a fresh fixed cutoff.
bash "$ROOT/google-writer-wif-verify.sh" "$IDENTITY" --verify-jwks
read_policy
CUTOFF="$(( $(date +%s) + GRANT_SECONDS ))"
UTC="$(date -u -d "@$CUTOFF" +%Y-%m-%dT%H:%M:%SZ)"
python3 "$ROOT/cloud_account_policy.py" plan "$IDENTITY" "$NUMBER" "$WORK/current.json" "$UTC" > "$WORK/grant.json"
armed=1
# Install the expiring exact-subject binding while the account and provider
# are disabled. Etag prevents replacing a concurrently changed policy.
set_policy "$WORK/grant.json"
read_policy
python3 "$ROOT/cloud_account_policy.py" verify "$IDENTITY" "$NUMBER" "$WORK/current.json" "$UTC"
# A successful policy readback is not proof of effective propagation.
# Both cloud identities stay disabled while the permission settles.
verify_account_disabled
[[ "$(read_provider | python3 "$ROOT/cloud_sts_condition.py" restore "$IDENTITY" "$NUMBER")" == BASE_CONDITION_PRESENT ]]
echo ACCOUNT_PROPAGATION_WAIT_STARTED
echo "Do not type or press Enter in this terminal during propagation; input can be queued and close the window immediately."
sleep "$PROPAGATION_SECONDS" &
WAIT_PID=$!
wait "$WAIT_PID"
WAIT_PID=""
# Revalidate the exact grant and disabled identity baseline after the wait.
read_policy
python3 "$ROOT/cloud_account_policy.py" verify "$IDENTITY" "$NUMBER" "$WORK/current.json" "$UTC"
verify_account_disabled
[[ "$(read_provider | python3 "$ROOT/cloud_sts_condition.py" restore "$IDENTITY" "$NUMBER")" == BASE_CONDITION_PRESENT ]]
[[ "$(date +%s)" -lt "$(( CUTOFF - MIN_OPEN_REMAINING ))" ]]
echo ACCOUNT_PROPAGATION_WAIT_COMPLETED
echo ACCOUNT_DISABLED_BASELINE_RECHECKED
# A distinct owner checkpoint after propagation, while both identities are disabled.
# This is an attestation, not provider proof of the Drive permission or owner session.
read -r -t 30 -p "Type DRIVE-AND-LOCAL-READY after verifying expiry and exclusive custody: " readiness
[[ "$readiness" == DRIVE-AND-LOCAL-READY ]]
read_policy
python3 "$ROOT/cloud_account_policy.py" verify "$IDENTITY" "$NUMBER" "$WORK/current.json" "$UTC"
verify_account_disabled
[[ "$(read_provider | python3 "$ROOT/cloud_sts_condition.py" restore "$IDENTITY" "$NUMBER")" == BASE_CONDITION_PRESENT ]]
[[ "$(date +%s)" -lt "$(( CUTOFF - MIN_OPEN_REMAINING ))" ]]
# Do not extend the IAM cutoff. Bound provider assertion acceptance by the same cutoff
# and count activation time from before the first enable request.
ACTIVATION_START="$SECONDS"
CONDITION="$(python3 "$ROOT/cloud_sts_condition.py" bounded "$IDENTITY" "$CUTOFF")"
gcloud iam service-accounts enable "$SA" --project="$PROJECT" --quiet >/dev/null
# A successful enable response is not a verified enabled state. Observe only;
# never issue a second enable. Keep the provider disabled until confirmed.
account_confirmed=0
for attempt in 1 2 3; do
  [[ "$(( SECONDS - ACTIVATION_START ))" -lt "$WINDOW_SECONDS" ]]
  [[ "$(date +%s)" -lt "$(( CUTOFF - MIN_OPEN_REMAINING ))" ]]
  if ! timeout 10s gcloud iam service-accounts describe "$SA" --project="$PROJECT" --format=json > "$WORK/account-readback.json"; then
    echo ACCOUNT_ENABLE_READBACK_REQUEST_FAILED >&2
    exit 1
  fi
  account_state="$(python3 - "$SA" "$WORK/account-readback.json" <<'PY'
import json,sys
try:
    with open(sys.argv[2],encoding="utf-8") as f:
        p=json.load(f)
    if not isinstance(p,dict) or p.get("email")!=sys.argv[1]:
        raise ValueError()
    disabled=p.get("disabled",False)
    if not isinstance(disabled,bool):
        raise ValueError()
    print("DISABLED" if disabled else "ENABLED")
except Exception:
    sys.exit("ACCOUNT_ENABLE_READBACK_INVALID")
PY
)"
  if [[ "$account_state" == ENABLED ]]; then
    account_confirmed=1
    break
  fi
  echo "ACCOUNT_ENABLE_READBACK_STILL_DISABLED_ATTEMPT=$attempt"
  if [[ "$attempt" != 3 ]]; then
    sleep 5 &
    WAIT_PID=$!
    wait "$WAIT_PID"
    WAIT_PID=""
  fi
done
if [[ "$account_confirmed" != 1 ]]; then
  echo ACCOUNT_ENABLE_NOT_CONFIRMED >&2
  exit 1
fi
echo WRITER_ACCOUNT_TEMPORARILY_ENABLED
# Revalidate the exact grant and unopened provider before opening it.
read_policy
python3 "$ROOT/cloud_account_policy.py" verify "$IDENTITY" "$NUMBER" "$WORK/current.json" "$UTC"
[[ "$(read_provider | python3 "$ROOT/cloud_sts_condition.py" restore "$IDENTITY" "$NUMBER")" == BASE_CONDITION_PRESENT ]]
[[ "$(( SECONDS - ACTIVATION_START ))" -lt "$WINDOW_SECONDS" ]]
[[ "$(date +%s)" -lt "$(( CUTOFF - MIN_OPEN_REMAINING ))" ]]
gcloud "${PROVIDER[@]}" update-oidc private-oidc "${FLAGS[@]}" --no-disabled --attribute-condition="$CONDITION" --quiet >/dev/null
read_provider | python3 "$ROOT/cloud_sts_condition.py" open "$IDENTITY" "$CUTOFF" "$NUMBER"
[[ "$(date +%s)" -lt "$(( CUTOFF - MIN_OPEN_REMAINING ))" ]]
REMAINING="$(( WINDOW_SECONDS - (SECONDS - ACTIVATION_START) ))"
OPEN_EPOCH="$(date +%s)"
# Reserve a full 300-second assertion lifetime before the IAM cutoff. Never extend.
MAX_REMAINING="$(( CUTOFF - JWT_MARGIN - OPEN_EPOCH ))"
if (( REMAINING > MAX_REMAINING )); then REMAINING="$MAX_REMAINING"; fi
[[ "$REMAINING" -ge "$(( MIN_HANDOFF_SECONDS + 2 ))" && "$REMAINING" -le "$WINDOW_SECONDS" ]]
echo LIVE_CLOUD_WINDOW_OPEN
echo "ACCOUNT_OPERATOR_WINDOW_REMAINING_SECONDS=$REMAINING"
echo "Only use the separately reviewed live local controller while this terminal is waiting. Any input closes the cloud window."
# Operator handoff is timing evidence only, not a signed cloud authorization.
# Generate a fresh command only after provider readback; never extend the window.
DEADLINE_EPOCH="$(( OPEN_EPOCH + REMAINING - 2 ))"
echo "ACCOUNT_WINDOW_OPEN_EPOCH=$OPEN_EPOCH"
echo "ACCOUNT_WINDOW_DEADLINE_EPOCH=$DEADLINE_EPOCH"
echo "LIVE_CLOUD_HANDOFF=$NUMBER $OPEN_EPOCH $DEADLINE_EPOCH"
echo "IAM_ISSUANCE_CUTOFF_EPOCH=$CUTOFF"
echo "CLOUD_HANDOFF_IS_TIMING_EVIDENCE_ONLY"
echo ACCOUNT_OPERATOR_WAITING_FOR_CLOSE
WAIT_STARTED="$SECONDS"
WAIT_SECONDS="$(( DEADLINE_EPOCH - $(date +%s) ))"
[[ "$WAIT_SECONDS" -gt 0 ]]
if read -r -t "$WAIT_SECONDS" _; then
  echo CLOUD_ACCOUNT_WINDOW_CLOSED_BY_INPUT
else
  read_status=$?
  if [[ "$read_status" -gt 128 ]]; then
    echo CLOUD_ACCOUNT_WINDOW_WAIT_TIMEOUT_OR_INTERRUPTED
  else
    echo CLOUD_ACCOUNT_WINDOW_INPUT_ENDED
  fi
  echo CLOUD_ACCOUNT_WINDOW_READ_ENDED
fi
echo "ACCOUNT_OPERATOR_WAIT_ELAPSED_SECONDS=$(( SECONDS - WAIT_STARTED ))"
# Close explicitly on normal completion, rather than relying solely on EXIT.
# Keep the emergency trap armed until this closure attempt finishes.
echo CLOUD_ACCOUNT_NORMAL_CLOSE_STARTED
if close_window; then
  armed=0
  echo CLOUD_ACCOUNT_NORMAL_CLOSE_VERIFIED
else
  armed=0
  echo CLOUD_ACCOUNT_MANUAL_CLOSE_REQUIRED >&2
  exit 1
fi
exit 0
