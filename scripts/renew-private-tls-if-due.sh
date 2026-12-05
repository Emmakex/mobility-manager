#!/usr/bin/env bash
# Fixed 10-day threshold. No network download, no configurable endpoint or credentials.
set -Eeuo pipefail
umask 077
MODE="${1:-}"
[[ "$(id -u)" != 0 && "$#" == 1 && "$(node --version)" == v22.16.0 ]] || { echo OPERATOR_NODE22_REQUIRED; exit 1; }
case "$MODE" in
  apply) [[ "${GITHUB_ACTIONS:-}" != true ]] || exit 1;;
  lab) [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1;;
  *) echo INVALID_MODE; exit 1;;
esac
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$HOME/.mobility-identity-staging"
CERT="$DIR/tls.crt"
fail(){ echo "$1" >&2; exit 1; }
[[ -d "$DIR" && ! -L "$DIR" && "$(stat -c '%u:%a' "$DIR")" == "$(id -u):700" ]] || fail PRIVATE_DIR_MISMATCH
[[ -f "$CERT" && ! -L "$CERT" && "$(stat -c '%u' "$CERT")" == "$(id -u)" ]] || fail PRIVATE_CERT_MISMATCH
# Noninteractive maintenance must work without changing sudo policy or using an interactive ticket.
if [[ "$MODE" == apply ]]; then
  sudo -n -k true || fail NONINTERACTIVE_SUDO_UNAVAILABLE
  [[ "$(sudo -n -k systemctl show mobility-crm-health.service -p User --value)" == mobility-runtime ]] || fail RUNTIME_USER_MISMATCH
  [[ "$(sudo -n -k systemctl show mobility-crm-health.service -p UnitFileState --value)" == enabled ]] || fail RUNTIME_NOT_ENABLED
  [[ "$(openssl x509 -in "$CERT" -noout -fingerprint -sha256)" == "$(sudo -n -k openssl x509 -in /etc/mobility-runtime/credentials/tls.crt -noout -fingerprint -sha256)" ]] || fail RUNTIME_TRUST_MISMATCH
  if sudo -n -k test -e /etc/mobility-connection || sudo -n -k test -L /etc/mobility-connection; then
    sudo -n -k test -d /etc/mobility-connection && ! sudo -n -k test -L /etc/mobility-connection || fail CONNECTION_DIRECTORY_MISMATCH
    [[ "$(sudo -n -k stat -c '%u:%a' /etc/mobility-connection)" == 0:710 ]] || fail CONNECTION_DIRECTORY_PERMISSIONS
    sudo -n -k test -f /etc/mobility-connection/issuer-trust.pem && ! sudo -n -k test -L /etc/mobility-connection/issuer-trust.pem || fail CONNECTION_TRUST_MISSING
    [[ "$(sudo -n -k stat -c '%u:%g:%a' /etc/mobility-connection/issuer-trust.pem)" == 0:0:444 ]] || fail CONNECTION_TRUST_PERMISSIONS
    [[ "$(openssl x509 -in "$CERT" -noout -fingerprint -sha256)" == "$(sudo -n -k openssl x509 -in /etc/mobility-connection/issuer-trust.pem -noout -fingerprint -sha256)" ]] || fail CONNECTION_TRUST_MISMATCH
    echo MOBILITY_CONNECTION_TRUST_CURRENT
  fi
fi
openssl x509 -in "$CERT" -noout -checkend 3600 >/dev/null || fail TLS_MANUAL_RECOVERY_REQUIRED
curl -q --noproxy '*' --silent --fail --cacert "$CERT" --connect-timeout 2 --max-time 5 --output /dev/null "https://127.0.0.1:18446/realms/mobility-workload/.well-known/openid-configuration" || fail TLS_CURRENT_PROBE_FAILED
if openssl x509 -in "$CERT" -noout -checkend 864000 >/dev/null; then
  echo MOBILITY_TLS_NOT_DUE
  openssl x509 -in "$CERT" -noout -enddate
  exit 0
fi
echo MOBILITY_TLS_RENEWAL_DUE
MOBILITY_TLS_UNATTENDED=1 bash "$ROOT/scripts/rotate-private-tls.sh" "$MODE"
openssl x509 -in "$CERT" -noout -checkend 2505600 >/dev/null || fail TLS_RENEWED_LIFETIME_INVALID
echo MOBILITY_TLS_SCHEDULED_RENEWAL_OK
