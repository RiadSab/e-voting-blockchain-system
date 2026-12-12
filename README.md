# E-Vote

E-Vote is a web app for running small elections, such as a student council or an association, where the vote stays private and the count is public.

Voters register with an account, then vote without it. Their browser encrypts the ballot and proves they are on the voter list without saying who they are. Ballots are stored on an Ethereum-compatible blockchain, so a recorded ballot cannot be changed or removed, and nobody can vote twice.

## How it works

1. An **admin** adds candidates and publishes the election with its dates.
2. A **voter** signs in and registers. The browser creates a 12-word passphrase that never leaves it.
3. When voting opens, the voter picks a candidate and enters the passphrase. No account is used.
4. After voting closes, the encrypted ballots are added together and only the totals are decrypted.

## What is inside

| Folder | Role |
|---|---|
| `client` | Web app for voters and admins (React) |
| `server` | Accounts, elections and registration (Spring Boot) |
| `contracts` | Election rules on the blockchain (Solidity) |
| `crypto` | Ballot encryption, proofs and counting (Rust) |
| `relayer` | Sends transactions, so voters need no wallet (TypeScript) |
| `merkle` | Serves the public voter list (TypeScript) |
| `infra` | Local setup with Docker |

## Run it locally

You need Docker, Foundry, Node 22.13+, Java 21, Maven and `jq`.

```sh
git submodule update --init --recursive
(cd contracts/lib/semaphore && yarn install)
infra/bootstrap.sh
(cd server && mvn spring-boot:run)
```

In a second terminal:

```sh
cd client && npm install && npm run dev
```

Open http://localhost:5173 and sign in as `admin`, `voter1`, `voter2` or `voter3`. The password is the username.

Publishing an election needs a key. With Rust installed, create one and paste the printed `x` and `y` into the form:

```sh
cd crypto && cargo run --features cli --bin tally-cli -- keygen --out key.json
```

## Status

This is a learning project, not ready for real elections. The contracts check every ballot and only accept a tally with valid decryption proofs. But counting is still manual: there is no tool yet to export the ballots from the chain for `tally-cli`. Whoever holds the election key could also decrypt a single ballot.
