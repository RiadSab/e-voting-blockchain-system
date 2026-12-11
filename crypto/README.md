# evote-crypto

**Election cryptography for the e-voting platform, built from first principles and frozen as a spec.**

Exponential ElGamal over BN254 · hand-written sigma proofs (0/1 OR-proofs, sum-to-1, decryption correctness) · homomorphic per-candidate tally · hardened Fiat–Shamir transcripts · frozen wire formats shared byte-for-byte with the Solidity verifier and the TypeScript services · WASM bindings for the browser · an offline tally CLI · deterministic golden test vectors.

This crate is the **reference implementation of protocol `EVOTE/BN254/v1`** (normative spec: [`docs/plan/04-cryptography.md`](../docs/plan/04-cryptography.md)). It is stateless by design: inputs are values/bytes, outputs are values/bytes — no storage, no network, no chain access.

```
cargo test --features cli,vectors   → 50 tests, 0 failures
cargo clippy --all-targets          → 0 warnings
cargo check --target wasm32-unknown-unknown --features wasm → clean
```

---

## Table of contents

1. [What this library is (and is not)](#1-what-this-library-is-and-is-not)
2. [The cryptography, explained](#2-the-cryptography-explained)
3. [Protocol constants](#3-protocol-constants)
4. [Wire formats (frozen)](#4-wire-formats-frozen)
5. [Building](#5-building)
6. [Rust API guide](#6-rust-api-guide)
7. [Browser integration (WASM)](#7-browser-integration-wasm)
8. [The tally CLI](#8-the-tally-cli)
9. [CLI file formats](#9-cli-file-formats)
10. [Implementing the Solidity verifier against this library](#10-implementing-the-solidity-verifier-against-this-library)
11. [Golden test vectors](#11-golden-test-vectors)
12. [Security notes & invariants](#12-security-notes--invariants)
13. [Testing](#13-testing)
14. [Versioning & the freeze rule](#14-versioning--the-freeze-rule)
15. [Module map](#15-module-map)

---

## 1. What this library is (and is not)

| Owns | Does NOT own |
|---|---|
| ElGamal keygen / encrypt / decrypt on BN254 G1 | Voter eligibility & uniqueness → **Semaphore** (the only coupling is the ballot digest, §4.4) |
| Ballot validity proofs: per-slot 0/1 OR-proofs + sum-to-1 | State, storage, network, RPC, chain transactions |
| Decryption-correctness proofs (Chaum–Pedersen) | Election lifecycle, business logic, key custody policy |
| Homomorphic fold + BSGS count recovery | SNARK circuits, trusted setups, proving keys (there are none here — every proof is a group equation) |
| All serialization: binary wire, JSON, contract-ABI view, the Semaphore-message digest | |
| Full-election universal verification (`verify_election`) | |

Three faces, one crate:

- **Library** — what the rest of this README documents.
- **WASM** (`--features wasm`) — the browser boundary: encrypt + prove + digest on the voter's machine, so no secret ever leaves it.
- **`tally-cli`** (`--features cli`) — the offline ceremony/tally tool: it reads *exported files*, never RPC, so the machine holding the election secret key needs no network.

---

## 2. The cryptography, explained

Additive notation throughout. `g` is the BN254 G1 generator `(1, 2)`; scalars live in `F_r`.

### 2.1 Exponential ElGamal (`elgamal`)

- KeyGen: `sk ←$ F_r`, `pk = g·sk`
- Encrypt(m; β): `(c1, c2) = (g·β, g·m + pk·β)` — the message rides **in the exponent**
- Add: `(c1+c1′, c2+c2′)` encrypts `m+m′` → ciphertexts are additively homomorphic
- Decrypt: `g·m = c2 − sk·c1`, then recover the integer `m` with **baby-step giant-step** over `[0, max]` (O(√max); the linear scan survives as a test oracle)

A ballot for candidate `k` among `n` is a **one-hot vector**: `n` ciphertexts, slot `k` encrypting 1, the rest 0. The election tally is the componentwise homomorphic sum of all ballots — individual ballots are never decrypted.

### 2.2 Why two proof families per ballot

| Attack ballot | Caught by |
|---|---|
| `[5, 0, −4]` (garbage entries, sums to 1) | per-slot **0/1 OR-proofs** |
| `[1, 1, 0]` (two votes), `[0, 0, 0]` (empty) | **sum-to-1 proof** |

Neither alone suffices; both together force exactly one-hot. Both properties have permanent negative tests.

### 2.3 The 0/1 OR-proof (`sigma`) — disjunctive Chaum–Pedersen, CDS94

Statement for `(c1, c2)`: ∃β: `c1 = g·β ∧ (c2 − g·v) = pk·β` for `v = 0` **or** `v = 1`.

- Branch `v` treats `(c1, c2 − g·v)` as a DH pair under bases `(g, pk)`.
- **Honest branch** (the real `v`): commit `a1 = g·ρ`, `a2 = pk·ρ`; its challenge is *forced*: `c_honest = C − c_fake (mod r)`; respond `z = ρ + c_honest·β`.
- **Simulated branch** (the false `v`): pick `c_fake, z_fake` first, back-solve `a1 = g·z − c1·c`, `a2 = pk·z − m_v·c` so the verifier's equations hold.
- **Verify**: `c0 + c1 ≡ C (mod r)` where `C` is the Fiat–Shamir challenge over the whole transcript, and for each branch: `g·z == a1 + c1·c` ∧ `pk·z == a2 + m_v·c`.

Soundness: once the transcript fixes `C`, at most one branch can be simulated — a prover of `[5]` has no honest branch and fails. Zero-knowledge: both branches look identical; the verifier cannot tell which was simulated (the vote stays hidden).

### 2.4 The sum-to-1 proof (`ballot`)

Let `(C1, C2) = Σᵢ (c1ᵢ, c2ᵢ)` and `B = Σᵢ βᵢ`. Then `C1 = g·B` and `C2 = g·(Σmᵢ) + pk·B`. "Σmᵢ = 1" is the plain Chaum–Pedersen statement `C1 = g·B ∧ (C2 − g) = pk·B`: one random `ρ` commits on both bases, one response `z = ρ + c·B` satisfies both equations — sharing ρ is what proves the same `B` is behind both.

*v2 note:* approval voting = sum-to-k. The math is identical, but the target `k` MUST then enter the transcript; v1 freezes `k = 1` implicit.

### 2.5 The decryption-correctness proof (`tally`)

At tally time, for candidate `i` with aggregate `(C1ᵢ, C2ᵢ)`, the operator publishes the share `Sᵢ = sk·C1ᵢ`, the count `tᵢ`, and a Chaum–Pedersen proof of **equal discrete logs**: `log_g(pk) = log_{C1ᵢ}(Sᵢ)` (bases `(g, C1ᵢ)`, publics `(pk, Sᵢ)`, witness `sk`).

Any verifier then checks **`g·tᵢ == C2ᵢ − Sᵢ`**.

Consequences: only the `sk` holder can produce valid proofs, and *no* `sk` holder can prove a wrong count. This is what makes on-chain tally publication permissionless and trustless (plan ADR-006) — the proof is the authorization.

### 2.6 Hardened Fiat–Shamir (`transcript`)

Every challenge binds, in this order:

```
keccak256( TAG ‖ ctx ‖ [index] ‖ statement points ‖ commitments ) mod r
```

- `TAG` = keccak256 of an ASCII domain label (§3) — separates protocols sharing the hash.
- `ctx` = 96 bytes: `chainId (uint256 BE) ‖ electionAddress (12 zero bytes + 20) ‖ electionId (uint256 BE)` — kills cross-chain / cross-election proof transplantation.
- `index` = slot / candidate position — kills cross-slot transplantation (tested: swapping two zero-slots' proofs fails).
- The public key and every statement point are always hashed — the "Frozen Heart" lesson: bind *every* public input before deriving the challenge.

The verifier always **recomputes** challenges; the transmitted `c` on CP-shaped proofs must match the recomputed one (loud failure on encoding drift). For OR-proofs the branch challenges are inputs, but only their sum against the recomputed `C` is trusted.

### 2.7 Schnorr proof of possession (`schnorr`)

Optional ceremony artifact: publishing `pk` with a PoP (`t = g·ρ`, `c = H(TAG_POP ‖ g ‖ pk ‖ t)`, `z = ρ + c·sk`) proves the authority actually holds `sk`. Not context-bound — keys exist before elections do.

---

## 3. Protocol constants

```
Curve      BN254 / alt_bn128 G1, additive; generator g = (1, 2); cofactor 1
p (base)   21888242871839275222246405745257275088696311157297823662689037894645226208583
r (scalar) 21888242871839275222246405745257275088548364400416034343698204186575808495617

Domain labels (tag = keccak256(label)):
  "EVOTE/BN254/OR/v1"    per-slot 0/1 OR-proof
  "EVOTE/BN254/SUM/v1"   sum-to-1 proof
  "EVOTE/BN254/DEC/v1"   decryption-correctness proof
  "EVOTE/BN254/POP/v1"   key proof-of-possession

Transcripts (points are 64-byte x‖y; indices are uint256 BE):
  OR   C = H( TAG_OR  ‖ ctx ‖ slot ‖ pk ‖ c1 ‖ c2 ‖ a1₀ ‖ a2₀ ‖ a1₁ ‖ a2₁ ) mod r
  SUM  C = H( TAG_SUM ‖ ctx ‖ pk ‖ C1 ‖ C2 ‖ a1 ‖ a2 ) mod r          (raw aggregate C2 — not the g-adjusted point)
  DEC  c = H( TAG_DEC ‖ ctx ‖ i ‖ pk ‖ C1ᵢ ‖ C2ᵢ ‖ Sᵢ ‖ t1 ‖ t2 ) mod r
  POP  c = H( TAG_POP ‖ g ‖ pk ‖ t ) mod r

Bounds     2 ≤ candidatesCount ≤ 32   (MAX bounds on-chain submitVote gas)
Spec id    "EVOTE/BN254/v1"; wire version byte 0x01
```

Why BN254: Ethereum's `ecAdd` (0x06, 150 gas) and `ecMul` (0x07, 6 000 gas) precompiles make per-ballot on-chain verification of these proofs affordable — the enabling fact of the whole design.

---

## 4. Wire formats (frozen)

One byte of disagreement between Rust, Solidity, and TypeScript means silent verification failure. These formats are **frozen**; the golden vectors (§11) enforce them mechanically.

### 4.1 Primitives

| Type | Encoding | Decode rules (enforced by this crate) |
|---|---|---|
| G1 point | 64 bytes `x ‖ y`, 32-byte BE field elements, uncompressed affine — the precompile layout | coordinates canonical (< p); on-curve (`y² = x³ + 3`); **infinity = 64 zero bytes** |
| Scalar (F_r) | 32 bytes BE | canonical (**< r**) — non-canonical encodings rejected (anti-malleability) |
| Index / id | uint256, 32 bytes BE | — |

### 4.2 Binary ballot (`wire`) — version 1

```
offset  size    field
0       1       version = 0x01
1       2       n = candidatesCount (u16 BE)
3       n·128   slots:      per slot  c1(64) ‖ c2(64)
…       n·384   or_proofs:  per slot  branch0 ‖ branch1, each = a1(64) ‖ a2(64) ‖ c(32) ‖ z(32)
…       192     sum_proof:  a1(64) ‖ a2(64) ‖ c(32) ‖ z(32)

total = 3 + 704·n bytes    (n=3 → 2 115 B, n=5 → 3 523 B)
```

Decoding validates version, bounds, **exact** length, every point, every scalar.

### 4.3 JSON ballot (`json`) — the REST boundary

```json
{
  "version": 1,
  "slots":    [ {"c1x":"0x…","c1y":"0x…","c2x":"0x…","c2y":"0x…"}, … ],
  "orProofs": [ {"b0":{"a1x":"0x…","a1y":"0x…","a2x":"0x…","a2y":"0x…","c":"0x…","z":"0x…"},
                 "b1":{ … }}, … ],
  "sumProof":  {"a1x":"0x…","a1y":"0x…","a2x":"0x…","a2y":"0x…","c":"0x…","z":"0x…"}
}
```

Hex is lowercase full-width on output; inputs tolerate short hex (left-padded) and uppercase. Conversion to core types runs **full validation**.

### 4.4 The ballot digest (`digest`) — the Semaphore coupling

```
digest = uint256( keccak256( abi.encode(electionId, c1x[], c1y[], c2x[], c2y[]) ) ) >> 8
```

This value is passed as the Semaphore proof's `message`. The contract recomputes it from the submitted ciphertexts and requires equality — so **nobody, including the relayer, can alter a ballot without invalidating its Semaphore proof**. `>> 8` keeps it in Semaphore's 248-bit message space; Semaphore re-hashes the message identically on its JS and Solidity sides, so this digest is the only value both sides must agree on.

The `abi.encode` head/tail layout is reimplemented here and pinned by a cross-implementation vector produced with ethers.js and accepted on-chain by the existing Foundry fixture (`213972…5253`). Don't hand-roll it elsewhere — call `ballot_digest` / the WASM `ballot_digest`, or copy the tested TS equivalent (viem `encodeAbiParameters`) and assert it against the vectors.

### 4.5 Contract-ABI view (`abi`)

`ballot_to_abi` reshapes a ballot into exactly the `submitVote` argument order (`c1x[], c1y[], c2x[], c2y[], slotProofs[{b0,b1}], sumProof`) as uint256 hex strings, so the relayer/frontend forwards without re-encoding.

---

## 5. Building

```bash
# library + all tests (unit, integration, golden vectors, doc)
cargo test --features cli,vectors

# lint / format
cargo clippy --all-targets --features cli,vectors,wasm
cargo fmt --check

# the offline ceremony/tally tool
cargo build --release --features cli          # → target/release/tally-cli

# regenerate golden vectors (byte-identical unless the protocol changed)
cargo run --features vectors --bin gen-vectors

# WASM (browser) — requires wasm-pack (cargo install wasm-pack)
rustup target add wasm32-unknown-unknown
wasm-pack build --target web --features wasm
#   → pkg/evote_crypto.js, pkg/evote_crypto_bg.wasm, TypeScript d.ts
```

Feature map: `default` = pure library · `wasm` = browser bindings (+`getrandom/js` on wasm32, declared in Cargo.toml) · `cli` = `tally-cli` binary · `vectors` = the `gen-vectors` binary (generation logic itself is always compiled so tests can re-derive).

---

## 6. Rust API guide

All proving/keygen functions take `&mut (impl RngCore + CryptoRng)` — production callers pass `rand::rngs::OsRng` (or `thread_rng()`); tests and the vector generator pass a seeded `ChaCha20Rng` for reproducibility.

### 6.1 The three roles in ~30 lines

```rust
use evote_crypto::{ballot, ctx::ElectionContext, elgamal, tally};

let mut rng = rand::thread_rng();

// ── Ceremony (offline machine) ─────────────────────────────────────────────
let keys = elgamal::keygen(&mut rng);          // keys.pk → metadata + createElection

// ── Every party agrees on the context ──────────────────────────────────────
let ctx = ElectionContext::new(11155111, election_contract_addr20, 1);

// ── Voter (browser, via WASM in production) ────────────────────────────────
let b = ballot::build_ballot(&ctx, /*choice*/ 1, /*n*/ 3, &keys.pk, &mut rng)?;
ballot::verify_ballot(&ctx, 3, &b, &keys.pk)?;                 // self-check
let message = evote_crypto::digest::ballot_digest(&ctx.election_id, &b.slots);
// → message goes into Semaphore's generateProof; ballot + proof → relayer

// ── Tally (offline machine again) ──────────────────────────────────────────
let agg = tally::fold_ballots(&all_ballots, 3)?;
let result = tally::tally(&ctx, &keys.sk, &agg, all_ballots.len() as u64, &mut rng)?;
// result.counts, result.shares, result.proofs → publishTally

// ── Auditor (anyone, from public data only) ────────────────────────────────
let report = tally::verify_election(&ctx, &keys.pk, 3, &all_ballots,
                                    Some(&onchain_aggregate), &result)?;
assert_eq!(report.counts, result.counts);
```

### 6.2 Key functions by task

| Task | Call |
|---|---|
| Generate election keys | `elgamal::keygen(rng) -> Keypair { sk, pk }` |
| Prove key possession (ceremony) | `schnorr::prove_possession / verify_possession` |
| Build a ballot | `ballot::build_ballot(ctx, choice, n, pk, rng) -> Result<Ballot>` |
| Verify one ballot | `ballot::verify_ballot(ctx, n, &ballot, pk) -> Result<(), VerifyFailure>` — the error names the failing slot/check |
| Semaphore message | `digest::ballot_digest(&ctx.election_id, &ballot.slots) -> [u8; 32]` |
| Fold ballots | `tally::fold_ballots(&ballots, n) -> Vec<Ciphertext>` |
| Provable tally | `tally::tally(ctx, sk, &agg, max_count, rng) -> TallyResult` |
| Verify a published tally | `tally::verify_tally(ctx, pk, &agg, &result)` — exactly what the contract runs |
| Verify a whole election | `tally::verify_election(ctx, pk, n, &ballots, Some(&claimed_agg), &result) -> ElectionReport` |
| Binary ⇄ struct | `wire::ballot_to_bytes / ballot_from_bytes` |
| JSON ⇄ struct | `json::ballot_to_json / ballot_from_json` (+ `BallotJson`, `TallyResultJson`, …) |
| Contract-call shape | `abi::ballot_to_abi(_json)` |
| Hex/point/scalar/uint256 utilities | `curve::*` (`point_from_hex`, `u256_from_str`, …) |

Error taxonomy: `CryptoError` = malformed *input* (bad hex, off-curve point, non-canonical scalar, out-of-range params); `VerifyFailure` = well-formed input whose *proofs fail* (`OrProof(slot)`, `SumProof`, `DecryptionProof(i)`, `WrongCount(i)`, `AggregateMismatch(i)`, `Ballot{ballot, source}`). Auditors want the second kind verbatim.

---

## 7. Browser integration (WASM)

Everything the *voter's machine* must compute happens through these five exports — the identity secret, the choice, and the encryption randomness never leave the browser.

### 7.1 Build & load

```bash
wasm-pack build --target web --features wasm     # → pkg/
```

Ship `pkg/` with your SPA (vendored — no CDN fetch at vote time). In the app:

```ts
import init, {
  spec, encrypt_ballot, verify_ballot, ballot_to_abi, ballot_digest,
} from "./vendor/evote_crypto/evote_crypto.js";

await init(); // loads the .wasm; panic hook auto-installs
console.log(JSON.parse(spec())); // {"spec":"EVOTE/BN254/v1","wireVersion":1,…}
```

### 7.2 The full voting flow (with Semaphore)

```ts
// Election data from the public catalog API:
const ctx = JSON.stringify({
  chainId: 11155111,
  electionAddress: election.contractAddress,
  electionId: election.electionIdOnChain,     // number or string, dec or 0x-hex
  numCandidates: election.candidates.length,
});
const pkHex = "0x" + election.pk.x.slice(2) + election.pk.y.slice(2); // 128 hex chars

// 1. Encrypt + prove (milliseconds; browser CSPRNG):
const ballotJson = encrypt_ballot(ctx, chosenSlotIndex, pkHex);

// 2. Self-check before spending the voter's one nullifier:
if (!verify_ballot(ctx, ballotJson, pkHex)) throw new Error("self-check failed");

// 3. The Semaphore message = the ballot digest:
const message = BigInt(ballot_digest(ctx, ballotJson));

// 4. Membership proof (identity secret stays here; run in a Web Worker — seconds):
import { generateProof } from "@semaphore-protocol/proof";
const semaphoreProof = await generateProof(identity, group, message,
                                           BigInt(election.electionIdOnChain));

// 5. Hand the relayer exactly what the contract takes:
const abi = JSON.parse(ballot_to_abi(ballotJson));
await fetch(RELAYER_URL + "/api/relay/votes", {
  method: "POST",
  headers: { "content-type": "application/json" },   // NO auth header — ever
  body: JSON.stringify({ electionAddress: election.contractAddress,
                         ballot: abi, semaphoreProof }),
});
// 6. Drop everything: the choice, the ballot, the identity — keep only the txHash.
```

Rules the integration must keep (they are the privacy properties):
- The vote page performs **zero authenticated calls**; the module graph of that page must not even import the authed HTTP client.
- Fetch the **whole member list** to build the Semaphore group locally; never query "give me *my* merkle proof" on the vote path (timing linkage).
- Nothing is persisted — no localStorage of β, choice, or ballot. The txHash is the only receipt.
- Errors from `encrypt_ballot`/`verify_ballot` throw JS exceptions with the Rust error text; `verify_ballot` returning `false` means well-formed but cryptographically invalid.

### 7.3 Verification page

The same module verifies: fetch ballots from chain events/calldata, `verify_ballot` each (Web Worker pool), fold, compare with `getAggregate()`, then check the published tally — the JS mirror of `tally::verify_election`. For the tally check in JS, either port the two CP equations with a BN254 lib or (simpler) ship this crate's `verify_tally` behind one more WASM export when you build that page.

---

## 8. The tally CLI

```bash
cargo build --release --features cli   # → target/release/tally-cli
```

Offline by design: consumes exported files, never RPC (the `sk` machine needs no network).

```text
tally-cli keygen   --out key.json [--pop]
    Generate the election keypair. Prints pk (→ metadata / createElection);
    writes key.json (THE SECRET) with loud warnings. --pop adds a Schnorr
    proof-of-possession for the ceremony record.

tally-cli verify   --election election.json --ballots ballots.json [--aggregate aggregate.json]
    Re-verify every ballot; with --aggregate, also check the claimed/on-chain
    aggregate equals the recomputed fold. Non-zero exit on any failure.

tally-cli tally    --election election.json --ballots ballots.json --key key.json \
                   --out tally.json [--max-count N]
    Verify everything (defense in depth), fold, decrypt, BSGS counts,
    per-candidate decryption proofs. Self-verifies before writing.
    Refuses a key that doesn't match the election's public key.

tally-cli bundle   --election … --ballots … --tally tally.json --out bundle.json
    Assemble the audit bundle, re-verify it, print sha256(bundle).
    → `ipfs add bundle.json`, then publishTally(…, cid, hash).

tally-cli calldata --tally tally.json
    Print publishTally arguments (tallies, shares, decProofs) as JSON for
    cast / a manual submission.

tally-cli simulate [--candidates 3] [--voters 10] [--seed 42]
    Self-contained demo election in memory: keygen → encrypted ballots →
    provable tally → universal verification. Great first command to run.
```

Ceremony runbook (v1, single key): run `keygen` on an **offline** machine → encrypt `key.json` at rest (age/GPG) → publish `pk` (+ PoP) in the metadata → after voting ends, export ballots on a networked machine (TS exporter over events/calldata), carry the file over → `verify`, `tally`, `bundle` offline → carry `tally.json`/`bundle.json` back → IPFS + `publishTally`.

## 9. CLI file formats

`election.json` — context + public key (numbers accept number|string, dec|0x-hex):

```json
{ "chainId": 11155111, "electionAddress": "0x…40hex…", "electionId": "1",
  "numCandidates": 3, "publicKey": { "x": "0x…", "y": "0x…" } }
```

`key.json` (SECRET) — written by `keygen`:

```json
{ "spec": "EVOTE/BN254/v1", "sk": "0x…", "pk": {"x":"0x…","y":"0x…"},
  "proofOfPossession": { "t": {"x":"0x…","y":"0x…"}, "c": "0x…", "z": "0x…" } }
```

`ballots.json` — `{"ballots": [BallotJson, …]}` or a bare array (§4.3 per ballot).
`aggregate.json` — `{"aggregate": [{"c1x":…,"c1y":…,"c2x":…,"c2y":…}, …]}` (export of the on-chain accumulator).
`tally.json` — election + `ballotCount`, `maxCount`, `aggregate`, and `tally: {shares:[{x,y}], proofs:[{a1x…z}], counts:[…]}`.
`bundle.json` — `{version, type:"evote-audit-bundle", spec, election, ballots, aggregate, tally}`; its sha256 goes on-chain next to the IPFS CID.

---

## 10. Implementing the Solidity verifier against this library

The on-chain `SigmaVerifier` (plan doc 05) must reproduce, byte for byte:

1. **Tags** — declare `keccak256("EVOTE/BN254/OR/v1")` etc. as constants.
2. **Transcripts** — `abi.encodePacked` in exactly the §3 order. `ctx` is `abi.encodePacked(uint256(block.chainid), uint256(uint160(address(this))), uint256(electionId))` — note the address is a left-padded 32-byte word. Points are packed as `(x, y)` uint256 pairs (identical bytes to this crate's 64-byte layout).
3. **Challenge reduction** — `uint256(keccak256(…)) % R` with `R` = the scalar order (§3). Matches `Fr::from_be_bytes_mod_order`.
4. **OR verification** — recompute `C`; require `addmod(c0, c1, R) == C` (never `+`); per branch `v` with `m_v = c2 − g·v` (point negation: `(x, p − y)`): `g·z == a1 + c1·c` and `pk·z == a2 + m_v·c` via `ecMul`/`ecAdd` precompiles.
5. **Sum verification** — fold the submitted slots with `ecAdd` (do NOT trust storage mid-transaction), hash the **raw** aggregate `C2`, verify against `(C1, C2 − g)`; require the transmitted `c` equals the recomputed one.
6. **Decryption verification** (`publishTally`) — per candidate: CP check against `(pk, Sᵢ)` on bases `(g, C1ᵢ)`, then `ecMul(g, tᵢ) == ecAdd(C2ᵢ, neg(Sᵢ))`.
7. **Scalar range** — `require(c < R && z < R)` on every scalar taken from calldata (this crate enforces the same at decode).
8. **Point validity** — the precompiles revert on off-curve inputs; make sure every calldata point actually flows through one (they all do in the checks above).
9. **Digest** — the existing `submitVote` line is already correct: `uint256(keccak256(abi.encode(electionId, c1x, c1y, c2x, c2y))) >> 8`.

Then wire the **golden vectors** (§11) into Foundry: load `vectors/vectors-v1.json` with `vm.readFile` + `vm.parseJson`, feed each case's ballot through the verifier (must pass), and re-run with every tamper class (must revert). The `orOverallChallenges` field gives you the expected `C` per slot to debug transcript mismatches field-by-field instead of staring at a boolean.

The same applies to TypeScript: assert viem's `encodeAbiParameters`-based digest against each case's `digest`, and re-encode `BallotJson` to identical JSON.

---

## 11. Golden test vectors

`vectors/vectors-v1.json` (≈56 KB, committed) is the **cross-stack serialization contract** (plan ADR-008):

- Generated **only** by this crate: `cargo run --features vectors --bin gen-vectors` — fixed-seed ChaCha20 (`seed = keccak256("EVOTE/VECTORS/V1")`), byte-identical on every run, self-verified during generation.
- Contents: the vector keypair (sk included — these are *test* vectors), the canonical context (chain 31337, address `0x11…11`, election 1), three ballot cases (n=2/3/5) each with full JSON, exact binary hex, digest, and per-slot overall OR challenges; a complete mini election (4 ballots → counts `[1,2,1]`) with aggregate, shares, proofs; and the ethers.js digest anchor.
- Enforced by `tests/golden_vectors.rs`: full re-verification of everything in the file, plus a **regeneration-is-byte-identical** test — if `generate()` drifts from the committed file, CI fails with "this is a protocol change".

**Rule:** a diff in this file is a protocol change. Regenerate deliberately, explain the diff in the PR, and expect the Solidity/TS suites to need the same bump.

---

## 12. Security notes & invariants

What a valid ballot + valid tally proves (the library's guarantees):

- Every counted ballot is a well-formed one-hot vector (§2.2) for **this** chain + election contract + election id.
- The published counts are exactly the decryption of the aggregate they were verified against — no key holder can prove a wrong count.
- `verify_election` additionally pins the aggregate to the supplied ballot set (and, when given, to the claimed/on-chain accumulator), so dropped or injected ballots are detected.

What this library does **not** provide (system-level, by design — see the plan's threat model):

- Eligibility/uniqueness (Semaphore's job), anonymity of the submission path (the relayer architecture's job).
- Protection from the `sk` holder decrypting *individual* ballots — v1 accepts a single trusted-for-privacy key holder, procedurally controlled; the v2 answer is threshold decryption (plan doc 04 §8).
- Receipt-freeness: a voter who keeps β can prove their vote. Integrations must not persist β (the WASM boundary never returns it).

Implementation invariants (each backed by a test):

1. **Canonical scalars** — decoders reject `≥ r` (`NonCanonicalScalar`): no two encodings of one proof.
2. **Point validation** — decoders reject non-canonical coordinates and off-curve points; infinity ⇄ `(0,0)` exactly like the precompiles; BN254 G1 cofactor 1 ⇒ on-curve is sufficient.
3. **Fresh β per slot** — β reuse across slots would make `c2ᵢ − c2ⱼ = g·(mᵢ − mⱼ)` vote-revealing; β = 0 harms only that voter. Randomness must be a CSPRNG (OsRng / browser crypto).
4. **Challenges recomputed, never trusted**; transmitted `c` must equal the recomputed one on CP-shaped proofs; OR branch challenges checked via their sum mod r.
5. **Context binds everything** — proofs are dead outside their chain/contract/election/slot (tested per binding).
6. **arkworks is not constant-time.** Acceptable where it runs: the browser (the voter's own secret) and the *offline* tally machine. Do not move `sk` operations into a networked service without revisiting this.
7. Vectors ship a test `sk` on purpose; a **real** election `sk` exists only in `key.json` on an offline machine (the CLI prints the handling rules every time).

---

## 13. Testing

```bash
cargo test --features cli,vectors
```

50 tests: 43 unit (every module: happy paths + the negative suite — `vote=5`, `[1,1,0]`, `[0,0,0]`, tampered fields, wrong pk/ctx/slot/index transplants, BSGS vs linear oracle, encoding tamper matrix, ethers digest anchor), 4 integration (full pipeline across all serialization boundaries, seeded determinism, decode-time canonicality, pk binding), 2 golden-vector (full file re-verification + regeneration byte-identity), 1 doc test.

The negative tests are the crown jewels — they prove the *security properties*, not the happy path. Never delete one; when you add a binding, add its transplant test.

---

## 14. Versioning & the freeze rule

- Protocol identity: `SPEC_ID = "EVOTE/BN254/v1"`, wire byte `0x01`, domain labels suffixed `/v1`.
- §3 and §4 are **frozen**. Any change = bump the wire version byte **and** the domain-label suffixes, regenerate vectors, and migrate every consumer in the same change set. There is no compatible-in-place edit to a transcript.
- The crate supersedes the exploratory `sidecar/` crate (kept untouched as history). Differences from it, all deliberate: hardened transcripts (tags + ctx + pk + indices — old proofs do not verify here, by design), rejected-by-decode canonicality, BSGS, the entire serialization/WASM/CLI/vectors layer, and caller-supplied RNG.

## 15. Module map

```
src/
  curve.rs           point/scalar codecs (precompile layout), hex, uint256 dec/hex
  ctx.rs             ElectionContext — the 96-byte challenge-binding block
  transcript.rs      domain tags + Transcript builder (keccak → mod r)
  elgamal.rs         Keypair, Ciphertext, encrypt/decrypt, homomorphic ops, BSGS
  sigma.rs           CpProof (generic Chaum–Pedersen) + OrProof (CDS94 0/1)
  ballot.rs          Ballot: build_ballot / verify_ballot / sum-to-1
  tally.rs           fold, prove/verify decryption, tally, verify_election
  digest.rs          abi.encode + keccak ≫ 8 (the Semaphore message)
  schnorr.rs         key proof-of-possession
  wire.rs            frozen binary format v1
  json.rs            JSON forms + CLI/bundle file schemas
  abi.rs             submitVote-shaped view
  vectors_format.rs  golden-vector schema + deterministic generation
  error.rs           CryptoError (bad input) / VerifyFailure (failed proof, says where)
  wasm.rs            [feature wasm] the five browser exports
  bin/tally_cli.rs   [feature cli] ceremony & tally tool
  bin/gen_vectors.rs [feature vectors] vector writer
tests/
  integration.rs     cross-module pipeline, determinism, decode hardening
  golden_vectors.rs  the cross-stack contract test
vectors/
  vectors-v1.json    THE frozen anchor — treat diffs as protocol changes
```

License: AGPL-3.0-only (matches the repository).
