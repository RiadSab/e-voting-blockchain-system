# Java application server

The Java server owns authentication, election metadata, candidate records and voter eligibility. Chain writes are durable commands sent to the TypeScript transaction service. Web3j uses a read-only transaction manager; Java needs no blockchain signing key.

## Configuration and startup

Start the existing Postgres and Keycloak dependencies, a local Anvil, and `tx-service` (see `../tx-service/README.md`). Set:

- `TX_SERVICE_TOKEN`: the same random token (32+ characters) as the transaction service.
- `TX_SERVICE_URL`: defaults to `http://localhost:4002`.
- `CONTRACT_DEPLOYMENT_INFO_PATH`: optional Spring environment override for `contract.deployment-info-path`; defaults to the existing Foundry deployments path.
- `RPC_URL`: defaults to `http://localhost:8545`.
- `SERVER_PORT`: choose a free port, e.g. `8083`, since Kubo uses `8080`.

The deployment loader accepts the chain-keyed JSON emitted by Foundry and selects the RPC chain ID. Supply a matching local `31337` entry; existing Sepolia addresses do not work on a fresh Anvil. Configure the Keycloak realm `e-vote-app` with realm roles `ADMIN` and `VOTER`. Run with `mvn spring-boot:run` after setting the variables. For a disposable local DB, the current `ddl-auto=update` creates the added operations table and candidate-slot columns; production migration management remains separate.

## Transactions

- `POST /api/admin/candidates` (ADMIN), body `{firstName,lastName,partyName?,partyId?,manifestCid?}` creates a candidate and returns its UUID before election creation.
- `POST /api/admin/elections` (ADMIN), `Idempotency-Key: <UUID>`, body `ElectionCreateRequest`. Required: title, IPFS CID, 0x-prefixed bytes32 metadata hash, public key coordinates, all four Unix-second time boundaries, distinct existing candidate UUIDs (2–32), and authority address. Optional tally verifier defaults to that authority. Candidate order becomes ballot slot order.
- `GET /api/admin/transactions/{operationId}` (ADMIN) returns operation progress. A confirmed creation's `resourceId` identifies the saved election.
- `POST /api/voter/elections/{electionId}/registration` (VOTER), body `{ "identityCommitment": "..." }`. The operation key is derived from election + authenticated subject; each account can register only one commitment per election. Repeating the same request resumes it; changing the commitment returns 409.
- `GET /api/voter/elections/{electionId}/registration` returns the caller's registration operation.
- `POST /api/elections/{electionId}/snapshot` (ADMIN) requests a membership snapshot after the registration window. It does not submit a nonexistent manual close transaction.

Creation and registration return 202 with `{operationId,resourceId,state,transactionHash,blockNumber,errorCode,errorMessage}`. Persist the operation ID and poll until `confirmed` or `failed`. Java saves commands before HTTP submission, polls pending commands in the background and applies confirmed creation/registration results idempotently. A lost HTTP response is retried with the same key. Do not assume a pending operation failed because a request timed out.

Votes are submitted directly by the browser to `POST http://localhost:4002/api/relay/votes` without JWTs/cookies. The former Java vote endpoint has been removed. See the transaction-service README for the encrypted-ballot/proof schema and status endpoint. The existing prototype frontend still needs browser encryption/proof generation before it can send that schema.

## Checks

`mvn test` starts an isolated H2 application context without Keycloak/RPC dependencies, exercises the HTTP client, transaction recovery, candidate ordering and authorization. It does not modify the development database. `mvn -DskipTests package` builds the application. The real-contract transaction integration test lives in `tx-service` (`npm run test:integration`). Run `npm run test:bridge` there to additionally exercise the live Java HTTP client against TypeScript and Anvil; the environment-dependent `LiveTxServiceTest` is skipped during ordinary Maven runs.
