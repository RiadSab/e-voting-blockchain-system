# E-Vote

E-Vote is a learning project for running small demo elections with encrypted ballots and a publicly verifiable count.

Voters register with an account, then vote anonymously. Their browser encrypts the ballot and proves membership in the voter list without revealing the voter's identity. The contract checks every ballot and accepts one ballot per registered voting credential. The registrar is trusted to admit eligible voters.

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

You need Docker with Compose, Foundry, Node 22.13+, Java 21, Maven, Rust and `jq`.

```sh
git submodule update --init --recursive
(cd contracts/lib/semaphore && node .yarn/releases/yarn-4.1.0.cjs workspaces focus --production semaphore-contracts)
infra/bootstrap.sh
(cd server && mvn spring-boot:run)
```

In a second terminal:

```sh
cd client && npm install && npm run dev
```

Open http://localhost:5173 and sign in as `admin`, `voter1`, `voter2` or `voter3`. The password is the username.

To register, a voter scans their ID card. A browser cannot read the card's chip, so in this demo the scan is a file: pick one from `infra/mock-cnie/cards`. Those cards are signed by a development authority (`node infra/mock-cnie/make-cards.mjs` makes new ones), and the server checks that signature, the card's expiry date and the election's minimum age. Each card can register once per election.

Publishing an election needs a public key. Generate a disposable key for the local demo and paste the printed `x` and `y` into the form. Choose a private path outside the checkout for the secret key file.

```sh
cd crypto && cargo run --features cli --bin tally-cli -- keygen --out "$HOME/evote-demo-key.json"
```

Add two candidates before creating an election. Set registration to open now and leave enough time before voting opens to register. When voting opens, use the Vote page while signed out. Save the receipt shown after the ballot is recorded.

## Count the votes

After voting closes, whoever holds the election key counts the votes. The key never touches a networked machine.

1. Export every ballot from the chain. It refuses while voting is open, or if a ballot is missing:

   ```sh
   cd tally && npm install && npm run tally -- export --election <contract address>
   ```

2. Copy the folder to the offline machine with the `tally-cli` binary (`cargo build --release --features cli` in `crypto`). Run the following commands there, using the path to the key file you generated for `--key`.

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

Anyone can re-check an election at `/verify/<contract address>` or follow **Verify this election yourself** on its results page. The page reads the blockchain and IPFS. It checks:

- the contract comes from the official factory
- the description file matches its fingerprint on chain
- the proofs for the encrypted ballots and their correspondence to the chain's vote events
- the ballots add up to the contract's encrypted totals
- the result's decryption proofs, and the audit file on IPFS.

A voter can also paste the receipt shown after voting to confirm their ballot was counted.

If transaction calldata is slow or unavailable, the verifier uses the proofs in the published audit file. If the RPC also lacks vote events, the page reports that it cannot check individual receipts or unique voters.

## Run the automated demo

The test creates an isolated Anvil, Postgres, Keycloak and IPFS stack on separate local ports. It registers three voters through the browser, checks that a forged card, bad ballot proof and second vote are refused, publishes the tally and verifies it from a signed-out browser.

```sh
(cd client && npm ci && npx playwright install chromium)
(cd tally && npm ci)
infra/e2e.sh
```

The test removes its containers and volumes on exit and prints the path to its logs and public verification report.

## Status

For demos and learning only. The holder of the single tally key can decrypt individual ballots. Someone watching a voter or demanding their passphrase can coerce a vote. A relayer or network observer may correlate submissions by IP address or timing.
