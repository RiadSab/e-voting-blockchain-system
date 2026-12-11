# E-Vote

Elections on an EVM chain where ballots are encrypted in the browser and cast without an account. Voters prove they are on the list with Semaphore, and only totals are decrypted.

| Folder | What it is |
|---|---|
| `client/` | React app for voters, admins and results |
| `server/` | Spring Boot API: accounts, catalog, registration |
| `contracts/` | Solidity contracts (Foundry) |
| `crypto/` | Rust ballot encryption, proofs and offline tally tool |
| `relayer/` | Sends every transaction, accepts anonymous votes |
| `merkle/` | Serves the voter list of an election |
| `infra/` | Docker stack, Keycloak realm, bootstrap script |

## Run it locally

You need Docker, Foundry, Node 22.13+, Java 21, Maven, `jq` and Rust (only for the tally tool).

```sh
git submodule update --init --recursive
(cd contracts/lib/semaphore && yarn install)
infra/bootstrap.sh
```

Then, in two terminals:

```sh
cd server && mvn spring-boot:run
```

```sh
cd client && npm install && npm run dev
```

Open http://localhost:5173. Test accounts are `admin`, `voter1`, `voter2` and `voter3`, each with its username as password.

To publish an election you need a key: `cd crypto && cargo run --features cli --bin tally-cli -- keygen --out key.json`, then paste the printed `x` and `y`. Keep `key.json` offline.

To start over: `cd infra && docker compose down -v`.

## Current limits

- The contracts do not check the ballot proofs yet, so a modified client could submit an invalid ballot.
- The tally is published by a trusted operator, and whoever holds the election key could decrypt single ballots.

Do not use this for a real election.
