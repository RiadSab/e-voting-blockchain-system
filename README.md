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
| `tally` | Exports the ballots for counting and publishes the result (TypeScript) |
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

To register, a voter scans their ID card. A browser cannot read the card's chip, so in this demo the scan is a file: pick one from `infra/mock-cnie/cards`. Those cards are signed by a development authority (`node infra/mock-cnie/make-cards.mjs` makes new ones), and the server checks that signature, the card's expiry date and the election's minimum age. Each card can register once per election.

Publishing an election needs a key. With Rust installed, create one and paste the printed `x` and `y` into the form:

```sh
cd crypto && cargo run --features cli --bin tally-cli -- keygen --out key.json
```

## Count the votes

After voting closes, whoever holds the election key counts the votes. The key never touches a networked machine.

1. Export every ballot from the chain. It refuses while voting is open, or if a ballot is missing:

   ```sh
   cd tally && npm install && npm run tally -- export --election <contract address>
   ```

2. Copy the folder to the offline machine with `key.json` and the `tally-cli` binary (`cargo build --release --features cli` in `crypto`), then run:

   ```sh
   tally-cli verify --election election.json --ballots ballots.json --aggregate aggregate.json
   tally-cli tally  --election election.json --ballots ballots.json --key key.json --out tally.json
   tally-cli bundle --election election.json --ballots ballots.json --tally tally.json --out bundle.json
   ```

3. Bring back `tally.json` and `bundle.json`, never `key.json`, and publish:

   ```sh
   npm run tally -- publish --dir <folder>
   ```

   This pins the bundle to IPFS and sends the result through the relayer. The contract accepts it only if the proofs match the ballots it counted.

## Check an election

Anyone can re-check an election at `/verify/<contract address>`, or from the "Verify this election yourself" link on its results. The page reads only the blockchain and IPFS, not the organiser's server, and checks:

- the contract comes from the official factory;
- the description file matches its fingerprint on chain;
- every ballot's proofs are valid, none is missing and no voter counts twice;
- the ballots add up to the contract's encrypted totals;
- the result's decryption proofs, and the audit file on IPFS.

A voter can also paste the receipt shown after voting to confirm their ballot was counted.

## Status

This is a learning project, not ready for real elections. The contracts check every ballot and accept only a proven result, but whoever holds the election key could also decrypt a single ballot.
