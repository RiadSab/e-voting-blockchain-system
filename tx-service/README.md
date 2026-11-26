# Transaction service

Java owns authentication, eligibility, metadata and application persistence. This service owns blockchain signing, ABI encoding, simulation, nonce allocation, broadcasting and receipts. Browser votes go directly to the public relay API.

Requires Node 22.13+ (built-in SQLite), npm, an RPC node, a funded signer and deployed contracts from `evote-foundry`. ABIs are checked in; after contract changes run `forge build --offline` in `evote-foundry`, then `npm run abi` here and review the diff.

## Run locally

Copy `.env.example` to `.env` and fill in the factory address, local authority signing key and a random shared service token. The signer must equal the factory's `electoralAuthority`; new elections must also use this signer as `electionAuthority` while the existing contracts require `onlyAuthority`. Use the same `TX_SERVICE_TOKEN` in Java. Never put the election **decryption** key in either service.

```sh
npm ci
npm run build
node --env-file=.env dist/index.js
```

Default port is 4002 (Kubo already occupies 4001). Java defaults to `TX_SERVICE_URL=http://localhost:4002`; run it with `TX_SERVICE_TOKEN` set and no signing key. Both services must select the same RPC chain and factory deployment. Java accepts the chain-keyed `deployments.json` produced by Foundry.

Run one transaction-service instance per signing account and database. Keep the SQLite database and its WAL on durable local storage. The process lock rejects a second instance using the same database; replicas using different database paths must not share a signer. The checked-in Dockerfile runs as a non-root user; mount a writable persistent volume at `/app/data` and supply the environment variables. No Vault dependency is required for this local setup.

## Internal API (Java only)

Every internal request requires `Authorization: Bearer <TX_SERVICE_TOKEN>`. Every POST also requires a stable `Idempotency-Key`. The same key and payload return the same operation; a changed payload returns 409. A key is global to internal operations.

- `POST /internal/elections`: `{ipfsCid,metadataHash,pkx,pky,registrationStartTime,registrationEndTime,startTime,endTime,candidatesCount,tallyVerifier,electionAuthority}`. All integers are strings; `metadataHash` is 0x-prefixed bytes32. This maps to all eleven factory arguments. Confirmed results include `electionAddress`, `electionId`, and `semaphoreGroupId`.
- `POST /internal/elections/{address}/registrations`: `{identityCommitment}`.
- `POST /internal/elections/{address}/tallies`: `{tallies: ["1","0"],proofCid,proofHash}`. Uses the current trusted `onTallyVerified` contract method; the signer must be that election's tally verifier. The broken intermediary TallyVerifier contract is not used.
- `GET /internal/operations/{operationId}`.
- `GET /healthz` (no authentication).

POST returns 202 while pending. Status bodies contain `{operationId,state,txHash?,blockNumber?,result?,error?}`. States: `queued`, `prepared`, `submitted`, `confirmed`, `failed`. Acceptance and a transaction hash do not mean confirmation. Terminal failures include a stable error code.

## Public anonymous vote API

`POST /api/relay/votes`, with JSON and **no Authorization header or cookies**:

```json
{
  "electionAddress": "0x...",
  "c1x": ["...", "..."], "c1y": ["...", "..."],
  "c2x": ["...", "..."], "c2y": ["...", "..."],
  "semaphoreProof": {
    "merkleTreeDepth": "...", "merkleTreeRoot": "...",
    "nullifier": "...", "message": "...", "scope": "...",
    "points": ["...", "...", "...", "...", "...", "...", "...", "..."]
  }
}
```

The browser must encrypt the ballot and generate the real Semaphore proof before calling this API. Candidate IDs, identity commitments, passphrases and JWTs are rejected. Ciphertext arrays must match in length, with 2–32 slots. The election must belong to the configured factory. The contract enforces the message/scope binding and nullifier uniqueness. Identical election/nullifier submissions reuse their operation; changed ciphertext/proof data under the same nullifier returns 409.

Poll `GET /api/relay/votes/{operationId}` until confirmed or failed. This route only exposes vote operations; it cannot retrieve admin operations. CORS allows configured SPA origins; requests omit credentials. The relay keeps short-lived in-memory rate-limit counters, with no request/access/IP/nullifier logging. Durable records contain public ballot data and signed chain transactions, not voter accounts. Network operators may still correlate traffic.

The current contracts do **not** verify the Rust OR/sum ballot proofs or decryption proofs on chain and still restrict voting to the authority. This service connects the existing local-demo contracts; the planned permissionless verifier redesign remains separate. Browser proof generation and the prototype voting page are not implemented by this server package.

## Recovery and checks

Commands are saved before dispatch. A signed transaction and its deterministic hash are durably saved **before** broadcast. On timeouts or restart, the worker checks the same hash and resends the same bytes. It does not create a replacement transaction or allocate another nonce while broadcast acceptance is uncertain. Receipts are checked for reverts and the configured confirmation count. Simulation failures never spend gas. Permanently dropped/replaced transactions require operator reconciliation; there is no automatic fee bumping.

```sh
npm run build
npm test
npm run test:integration
npm run test:bridge # also invokes the Java HTTP client against the live service
```

The integration test starts/stops its own Anvil, deploys the real contracts (using the dependency's published Poseidon library bytecode), creates one election, retries creation without duplication, registers fixture members, submits a real Semaphore proof through the anonymous endpoint, rejects a duplicate nullifier and publishes/reads counts. The trusted tally test demonstrates transport, not cryptographic tally correctness.

The bridge check requires Java/Maven and cached Maven dependencies. It creates an additional election through `TxServiceClient`, polls confirmation and verifies that replaying the Java request returns the original transaction.
