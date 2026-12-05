#!/usr/bin/env bash
# No sudo, no other project modification. plan is read-only; install creates only this stack.
set -Eeuo pipefail
umask 077
MODE="${1:-plan}"
case "$MODE" in plan|install|check|stop) ;; *) echo INVALID_MODE; exit 1;; esac
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MOBILITY_IDENTITY_DIR="$HOME/.mobility-identity-staging"
PROJECT=mobility-identity-staging
COMPOSE=(docker compose --project-name "$PROJECT" --file "$ROOT/deploy/identity/compose.yml")
KC_IMAGE="quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3"
PG_IMAGE="postgres@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73"
fail(){ echo "$1" >&2; exit 1; }
plan(){
  docker info --format '{{.ServerVersion}}' >/dev/null
  docker compose version >/dev/null
  [[ ! -e "$MOBILITY_IDENTITY_DIR" && ! -L "$MOBILITY_IDENTITY_DIR" ]] || fail PRIVATE_DIR_ALREADY_EXISTS
  [[ -z "$(docker ps -aq --filter "label=com.docker.compose.project=$PROJECT")" ]] || fail PROJECT_CONTAINERS_EXIST
  [[ -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT")" ]] || fail PROJECT_VOLUMES_EXIST
  [[ -z "$(docker network ls -q --filter "label=com.docker.compose.project=$PROJECT")" ]] || fail PROJECT_NETWORKS_EXIST
  [[ -z "$(ss -H -ltn 'sport = :18446')" ]] || fail PORT_18446_BUSY
  local mem
  mem="$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)"
  [[ "$mem" =~ ^[0-9]+$ && "$mem" -ge 5242880 ]] || fail MEMORY_HEADROOM_INSUFFICIENT
  local dockerroot
  dockerroot="$(docker info --format '{{.DockerRootDir}}')"
  # Preserve a provisional 4 GiB budget plus 20% free on both filesystems.
  for fs in "$HOME" "$dockerroot"; do
    df -Pk "$fs" | awk 'NR==2 {ok=($4-4194304 >= $2/5)} END {exit !ok}' || fail DISK_HEADROOM_INSUFFICIENT
  done
  docker image inspect "$KC_IMAGE" >/dev/null 2>&1 && echo KEYCLOAK_IMAGE_CACHED || echo KEYCLOAK_IMAGE_PULL_REQUIRED
  docker image inspect "$PG_IMAGE" >/dev/null 2>&1 && echo POSTGRES_IMAGE_CACHED || echo POSTGRES_IMAGE_PULL_REQUIRED
  echo MOBILITY_IDENTITY_PLAN_OK
}
check(){
  [[ -d "$MOBILITY_IDENTITY_DIR" && ! -L "$MOBILITY_IDENTITY_DIR" ]] || fail PRIVATE_DIR_MISSING
  [[ "$(stat -c '%u:%a' "$MOBILITY_IDENTITY_DIR")" == "$(id -u):700" ]] || fail PRIVATE_DIR_PERMISSIONS
  local ready=0
  for attempt in $(seq 1 90); do
    if curl --silent --fail --cacert "$MOBILITY_IDENTITY_DIR/tls.crt" --connect-timeout 2 --max-time 4 --output /dev/null "https://127.0.0.1:18446/realms/mobility-workload/.well-known/openid-configuration"; then ready=1; break; fi
    sleep 2
  done
  [[ "$ready" == 1 ]] || fail IDENTITY_STARTUP_FAILED
  local cid
  cid="$("${COMPOSE[@]}" ps -q keycloak)"
  [[ -n "$cid" && "$(docker port "$cid" 8443/tcp)" == "127.0.0.1:18446" ]] || fail IDENTITY_BINDING_MISMATCH
  local dbcid
  dbcid="$("${COMPOSE[@]}" ps -q postgres)"
  [[ -n "$dbcid" ]] || fail DATABASE_CONTAINER_MISSING
  # Compose port output is not authoritative for an unpublished EXPOSE declaration.
  # Read only port-related fields, never the container environment.
  docker inspect --format '{"bindings":{{json .HostConfig.PortBindings}},"publishAll":{{json .HostConfig.PublishAllPorts}},"networkMode":{{json .HostConfig.NetworkMode}},"ports":{{json .NetworkSettings.Ports}},"running":{{json .State.Running}}}' "$dbcid" |
    node "$ROOT/scripts/check-private-db-port.mjs" || fail DATABASE_PORT_EXPOSURE_UNVERIFIED
  echo DATABASE_HOST_PORTS_ABSENT
  WORK="$MOBILITY_IDENTITY_DIR" MOBILITY_LAB_PORT=18446 MOBILITY_EXPORT_PUBLIC=1 node "$ROOT/scripts/issuer-lab-check.mjs"
  echo MOBILITY_PRIVATE_IDENTITY_CHECK_OK
}
case "$MODE" in
  plan) plan;;
  install)
    plan
    [[ "$(node --version)" == "v22.16.0" ]] || fail NODE_22_16_REQUIRED
    mkdir -m 700 "$MOBILITY_IDENTITY_DIR"
    node "$ROOT/scripts/identity-private-init.mjs"
    openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1" -keyout "$MOBILITY_IDENTITY_DIR/tls.key" -out "$MOBILITY_IDENTITY_DIR/tls.crt" >/dev/null 2>&1
    # Container UID reads these bind mounts; owner-only parent protects them on host.
    chmod 644 "$MOBILITY_IDENTITY_DIR/realm.json" "$MOBILITY_IDENTITY_DIR/tls.key" "$MOBILITY_IDENTITY_DIR/tls.crt"
    "${COMPOSE[@]}" config --quiet
    "${COMPOSE[@]}" up -d
    check
    echo MOBILITY_PRIVATE_IDENTITY_INSTALL_OK
    ;;
  check) check;;
  stop) [[ -d "$MOBILITY_IDENTITY_DIR" && ! -L "$MOBILITY_IDENTITY_DIR" ]] || fail PRIVATE_DIR_MISSING; "${COMPOSE[@]}" stop;;
esac
