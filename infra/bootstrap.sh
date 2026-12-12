#!/usr/bin/env bash
# Starts the local stack and deploys the contracts. Safe to run twice.
set -euo pipefail
cd "$(dirname "$0")"

for tool in docker forge cast node jq curl openssl; do
	command -v "$tool" >/dev/null || { echo "Missing tool: $tool" >&2; exit 1; }
done

touch .env relayer.env && chmod 600 .env relayer.env
grep -q '^TX_SERVICE_TOKEN=' .env || echo "TX_SERVICE_TOKEN=$(openssl rand -hex 32)" >>.env
grep -q '^CNIE_HASH_KEY=' .env || echo "CNIE_HASH_KEY=$(openssl rand -hex 32)" >>.env

docker compose up -d --build --wait anvil app-db ipfs keycloak merkle
../contracts/script/deploy-local.sh http://127.0.0.1:8545
# The key is the public Anvil test account, never funded on a real network.
cat >relayer.env <<ENV
FACTORY_ADDRESS=$(jq -r '."31337".factory' ../contracts/deployments/deployments.json)
TX_PRIVATE_KEY=$(cast wallet private-key 'test test test test test test test test test test test junk')
ENV
docker compose up -d --build --wait relayer

cat <<'MSG'

Stack is ready. Now start, in two terminals:
  cd server && mvn spring-boot:run     http://localhost:8083
  cd client && npm install && npm run dev     http://localhost:5173

Accounts (password = username): admin, voter1, voter2, voter3
Reset everything: cd infra && docker compose down -v
MSG
