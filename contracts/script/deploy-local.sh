#!/usr/bin/env bash
# Deploys Semaphore and the factory to a local Anvil. Safe to run twice.
set -euo pipefail
cd "$(dirname "$0")/.."

RPC="${1:-http://127.0.0.1:8545}"
DEPLOYER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 # Anvil account 0
POSEIDON=0x3333333C0A88F9BE4fd23ed0536F9B6c427e3B93
POSEIDON_JS=lib/semaphore/node_modules/poseidon-solidity/deploy/PoseidonT3.js

has_code() { [[ "$(cast code "$1" --rpc-url "$RPC")" != 0x ]]; }

[[ "$(cast chain-id --rpc-url "$RPC")" == 31337 ]] || { echo "Not a local chain: $RPC" >&2; exit 1; }
[[ -f "$POSEIDON_JS" ]] || { echo "Run 'yarn install' in contracts/lib/semaphore first" >&2; exit 1; }

FACTORY="$(jq -r '."31337".factory // empty' deployments/deployments.json)"
if [[ -n "$FACTORY" ]] && has_code "$FACTORY"; then
	echo "Already deployed: $FACTORY"
	exit 0
fi

if ! has_code "$POSEIDON"; then
	# Too long for a command argument, so it goes through stdin.
	node -e '
		const p = require("./" + process.argv[1]);
		const tx = { from: process.argv[2], to: p.proxyAddress, data: p.data };
		console.log(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [tx] }));
	' "$POSEIDON_JS" "$DEPLOYER" | curl -sf -H 'Content-Type: application/json' -d @- "$RPC" >/dev/null
	for _ in {1..20}; do has_code "$POSEIDON" && break; sleep 0.5; done
	has_code "$POSEIDON" || { echo "Poseidon was not deployed" >&2; exit 1; }
fi

FOUNDRY_PROFILE=anvil forge script script/DeployAll.s.sol \
	--rpc-url "$RPC" --broadcast --unlocked --sender "$DEPLOYER"

FACTORY="$(jq -r '."31337".factory' deployments/deployments.json)"
has_code "$FACTORY" || { echo "Factory was not deployed" >&2; exit 1; }
echo "Factory: $FACTORY"
