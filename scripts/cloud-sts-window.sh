#!/usr/bin/env bash
# Owner-operated Cloud Shell window. No IAM grants or service-account activation.
# The terminal timer is not an independent cloud-side rollback.
set -Eeuo pipefail
set +x
umask 077
[[ "$#" == 2 && ( "$1" == plan || "$1" == close || "$1" == --authorize-sts-only ) ]]
[[ "${MOBILITY_GOOGLE_PROJECT:-}" == kairoseth-mobility-manager ]]
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT=kairoseth-mobility-manager
IDENTITY="$2"
[[ -f "$IDENTITY" && ! -L "$IDENTITY" ]]
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
PROVIDER=(iam workload-identity-pools providers)
FLAGS=(--project="$PROJECT" --location=global --workload-identity-pool=mobility-writer)
close_provider(){
  gcloud "${PROVIDER[@]}" update-oidc private-oidc "${FLAGS[@]}" --disabled --quiet >/dev/null &&
  bash "$ROOT/google-writer-wif-verify.sh" "$IDENTITY" --verify-jwks
}
if [[ "$1" == close ]]; then
  close_provider
  echo CLOUD_STS_WINDOW_CLOSED
  exit
fi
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
exec 8>"$HOME/.mobility-sts-window.lock"
flock -n 8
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
# Only this dedicated provider is toggled. No retry on ambiguous enable.
gcloud "${PROVIDER[@]}" update-oidc private-oidc "${FLAGS[@]}" --no-disabled --quiet >/dev/null
gcloud "${PROVIDER[@]}" describe private-oidc "${FLAGS[@]}" --format=json |
python3 -c 'import json,sys; p=json.load(sys.stdin); assert p["name"]==sys.argv[1] and p["state"]=="ACTIVE" and not p.get("disabled",False); print("CLOUD_STS_WINDOW_OPEN")' "projects/$NUMBER/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc"
# Nominal owner window begins after the enable operation completes.
# Google propagation may take longer; fail closed, do not extend/retry.
echo "Run the prepared OVH STS-only command once. Press Enter to close now."
if ! read -r -t 180 _; then echo CLOUD_STS_WINDOW_READ_ENDED; fi
# Close in EXIT trap, including failed or interrupted runs.
exit 0
