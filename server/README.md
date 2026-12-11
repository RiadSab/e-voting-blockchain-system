# Server

Owns accounts, the election catalog and voter registration. It signs nothing: every transaction goes through the relayer. It has no vote endpoint.

Start the stack with `infra/bootstrap.sh`, then run `mvn spring-boot:run` here. It listens on port 8083 and reads `TX_SERVICE_TOKEN` from `infra/.env`. Override `SERVER_PORT`, `RPC_URL`, `TX_SERVICE_URL`, `IPFS_API_URL` or `CLIENT_ORIGINS` there if needed.

## API

| Route | Who | What |
|---|---|---|
| `GET /api/public/elections[/{id}]` | anyone | Elections with key, dates, addresses and candidates in slot order |
| `GET /api/admin/candidates` | ADMIN | List candidates |
| `POST /api/admin/candidates` | ADMIN | `{firstName, lastName, partyName?}` |
| `POST /api/admin/elections` | ADMIN | Pins the metadata to IPFS, then creates the contract. Needs an `Idempotency-Key` UUID |
| `GET /api/admin/transactions/{id}` | ADMIN | Progress of an election creation |
| `POST /api/voter/elections/{id}/registration` | VOTER | `{identityCommitment}`, one per account |
| `GET /api/voter/elections/{id}/registration` | VOTER | Progress of that registration |

The two `POST` calls that reach the chain return 202 with `{operationId, state, transactionHash, errorCode, ...}`. Poll until `state` is `confirmed` or `failed`. A retry with the same key returns the same operation.

## Tests

`mvn test` runs on an in-memory database. The bridge test against a real chain lives in `relayer` (`npm run test:bridge`).
