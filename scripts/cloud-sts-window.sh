#!/usr/bin/env bash
# Owner-operated Cloud Shell window. No IAM grants or service-account activation.
# The terminal timer is not an independent cloud-side rollback. Restrict signed
# JWT expiry in the provider itself as an additional independent time boundary.
set -Eeuo pipefail
set +x
umask 077
[[ "$#" == 2 && ( "$1" == plan || "$1" == close || "$1" == --authorize-sts-only ) ]]
[[ "${MOBILITY_GOOGLE_PROJECT:-}" == kairoseth-mobility-manager ]]
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT=kairoseth-mobility-manager
IDENTITY="$2"
if [[ "$1" != close ]]; then [[ -f "$IDENTITY" && ! -L "$IDENTITY" ]]; fi
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
PROVIDER=(iam workload-identity-pools providers)
FLAGS=(--project="$PROJECT" --location=global --workload-identity-pool=mobility-writer)
# The subject is public; do not print it. Close first disables the provider,
# even if the public identity file or other baseline verification later fails.
base_condition(){
  python3 "$ROOT/cloud_sts_condition.py" base "$IDENTITY"
}
read_provider(){
  gcloud "${PROVIDER[@]}" describe private-oidc "${FLAGS[@]}" --format=json
}
close_provider(){
  gcloud "${PROVIDER[@]}" update-oidc private-oidc "${FLAGS[@]}" --disabled --quiet >/dev/null || return 1
  echo CLOUD_PROVIDER_DISABLE_REQUEST_COMPLETED
  local base
  base="$(base_condition)" || return 1
  # Restore only a recognized pilot condition, and only while disabled.
  # Unexpected drift stays disabled for owner review.
  local action number
  number="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" || return 1
  [[ "$number" =~ ^[0-9]{6,20}$ ]] || return 1
  [[ -f "$IDENTITY" && ! -L "$IDENTITY" ]] || return 1
  action="$(read_provider | python3 "$ROOT/cloud_sts_condition.py" restore "$IDENTITY" "$number")" || return 1
  if [[ "$action" == RESTORE_BASE_CONDITION ]]; then
    gcloud "${PROVIDER[@]}" update-oidc private-oidc "${FLAGS[@]}" --disabled --attribute-condition="$base" --quiet >/dev/null || return 1
  elif [[ "$action" != BASE_CONDITION_PRESENT ]]; then
    return 1
  fi
  bash "$ROOT/google-writer-wif-verify.sh" "$IDENTITY" --verify-jwks
}
if [[ "$1" == close ]]; then
  close_provider
  echo CLOUD_STS_WINDOW_CLOSED
  exit
fi
# Serialize normal open/plan invocations before checking baseline. Emergency
# close remains independently callable if a terminal is lost.
exec 8>"$HOME/.mobility-sts-window.lock"
flock -n 8
bash "$ROOT/google-writer-wif-verify.sh" "$IDENTITY" --verify-jwks
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
[[ "$NUMBER" =~ ^[0-9]{6,20}$ ]]
echo "WRITER_PROJECT_NUMBER=$NUMBER"
if [[ "$1" == plan ]]; then
  echo CLOUD_STS_WINDOW_PLAN_OK
  echo NO_CLOUD_CHANGES
  exit
fi
# Explicit approval assumes a fresh separately reviewed IAM inventory and
# prepared OVH release. Keep the existing cloud reader unchanged.
[[ -t 0 && -t 1 ]]
# Maximum JWT expiry fixed before opening, independent of the shell timer.
# A six-hundred-second cap accommodates the issuer's 300s token lifetime.
CUTOFF="$(( $(date +%s) + 600 ))"
CONDITION="$(python3 "$ROOT/cloud_sts_condition.py" bounded "$IDENTITY" "$CUTOFF")"
armed=1
cleanup(){
  local rc=$?
  trap - EXIT INT TERM HUP
  if [[ "$armed" == 1 ]]; then
    if close_provider; then
      echo CLOUD_STS_WINDOW_CLOSED
    else
      echo CLOUD_STS_MANUAL_CLOSE_REQUIRED >&2
      exit 1
    fi
  fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
# Only this dedicated provider is toggled and tightened, in one update.
# No retry on ambiguous enable. Never relax the subject/client/issuer condition.
gcloud "${PROVIDER[@]}" update-oidc private-oidc "${FLAGS[@]}" --no-disabled --attribute-condition="$CONDITION" --quiet >/dev/null
read_provider | python3 "$ROOT/cloud_sts_condition.py" open "$IDENTITY" "$CUTOFF" "$NUMBER"
[[ "$(date +%s)" -lt "$(( CUTOFF - 360 ))" ]]
echo "CLOUD_STS_ASSERTION_EXPIRY_CUTOFF=$CUTOFF"
# Nominal owner window begins after the enable operation completes.
# Google propagation may take longer; fail closed, do not extend/retry.
echo "Run the prepared OVH STS-only command once. Press Enter to close now."
if ! read -r -t 180 _; then echo CLOUD_STS_WINDOW_READ_ENDED; fi
exit 0
