#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
repo="$PWD"
scratch="$(mktemp -d)"
output="${E2E_OUTPUT_DIR:-$scratch/report}"
mkdir -p "$output"
export E2E_OUTPUT_DIR="$(realpath "$output")"
suffix="${scratch##*.}"
compose=(docker compose --env-file /dev/null -p "evote-e2e-${suffix,,}" -f infra/docker-compose.yml -f infra/e2e.compose.yml)
server_pid=""
client_pid=""
stack_started=false

cleanup() {
  status=$?
  trap - EXIT
  if [[ -n "$server_pid" ]]; then kill "$server_pid" 2>/dev/null || true; fi
  if [[ -n "$client_pid" ]]; then kill "$client_pid" 2>/dev/null || true; fi
  if "$stack_started"; then
    "${compose[@]}" logs --no-color >"$E2E_OUTPUT_DIR/compose.log" 2>&1 || true
    "${compose[@]}" down --volumes --remove-orphans >/dev/null || true
  fi
  rm -rf "$scratch/client"
  printf 'Run artifacts: %s\n' "$E2E_OUTPUT_DIR"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

build_server() (
  cd server
  mvn -B -ntp -U -DskipTests "$@" package
)

echo "Building the Spring Boot API"
build_log="$E2E_OUTPUT_DIR/server-build.log"
if ! build_server >"$build_log" 2>&1; then
  if ! grep -Eq 'Could not (find|transfer) artifact|Non-resolvable parent POM' "$build_log"; then
    tail -n 40 "$build_log" >&2
    exit 1
  fi
  echo "Maven Central download failed. Trying its alternate endpoint."
  if ! build_server --settings "$repo/infra/e2e-maven-settings.xml" >>"$build_log" 2>&1; then
    tail -n 40 "$build_log" >&2
    exit 1
  fi
fi
server_jars=("$repo"/server/target/backend-*.jar)
if [[ ${#server_jars[@]} -ne 1 || ! -f "${server_jars[0]}" ]]; then
  echo "Expected one packaged backend JAR in server/target." >&2
  exit 1
fi

export RPC_URL=http://localhost:18545 IPFS_API_URL=http://localhost:15001 TX_SERVICE_URL=http://localhost:14002
export VITE_RPC_URL="$RPC_URL" VITE_IPFS_GATEWAY=http://localhost:18080/ipfs VITE_RELAYER_URL="$TX_SERVICE_URL"
export VITE_MERKLE_URL=http://localhost:14000 VITE_SERVER_URL=http://localhost:18083 VITE_KEYCLOAK_URL=http://localhost:18082
export SERVER_PORT=18083 CLIENT_ORIGINS=http://localhost:5174
export SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:15432/evote
export SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI="$VITE_KEYCLOAK_URL/realms/e-vote-app"
export TX_SERVICE_TOKEN="$(openssl rand -hex 32)" CNIE_HASH_KEY="$(openssl rand -hex 32)"
export LOGGING_LEVEL_ORG_HIBERNATE_ORM_JDBC_BIND=OFF
export E2E_ANVIL_KEY="$(cast wallet private-key 'test test test test test test test test test test test junk')"
export VITE_FACTORY_ADDRESS="$(jq -er '."31337".factory' contracts/deployments/deployments.json)"

echo "Starting the isolated test stack"
stack_started=true
"${compose[@]}" up -d --wait --build anvil app-db ipfs keycloak merkle
contracts/script/deploy-local.sh "$RPC_URL"
export VITE_FACTORY_ADDRESS="$(jq -er '."31337".factory' contracts/deployments/deployments.json)"
"${compose[@]}" up -d --wait --build relayer

(cd crypto && cargo build --locked --features cli --bin tally-cli)
(cd client && npm run build -- --outDir "$scratch/client" >"$E2E_OUTPUT_DIR/client-build.log" 2>&1)

(cd server && exec java -jar "${server_jars[0]}") >"$E2E_OUTPUT_DIR/server.log" 2>&1 &
server_pid=$!
(cd client && exec node node_modules/vite/bin/vite.js preview --outDir "$scratch/client" --host localhost --port 5174 --strictPort) >"$E2E_OUTPUT_DIR/client.log" 2>&1 &
client_pid=$!

wait_for_http() {
  local url="$1" pid="$2" log="$3"
  for attempt in {1..90}; do
    if curl -fs --max-time 2 -o /dev/null "$url"; then return 0; fi
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 2
  done
  echo "Service failed to start at $url" >&2
  tail -n 40 "$log" >&2
  return 1
}

wait_for_http "$VITE_SERVER_URL/api/public/elections" "$server_pid" "$E2E_OUTPUT_DIR/server.log"
wait_for_http http://localhost:5174 "$client_pid" "$E2E_OUTPUT_DIR/client.log"
curl -fs --max-time 5 -X POST -o /dev/null "$IPFS_API_URL/api/v0/version"

(cd "$repo/client" && node scripts/e2e.mjs)
