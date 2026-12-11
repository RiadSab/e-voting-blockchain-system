//! Golden test vectors: the cross-stack serialization/transcript contract
//! (docs/plan/04-cryptography.md §7, ADR-008).
//!
//! The file `vectors/vectors-v1.json` is generated ONLY by this crate with a
//! fixed-seed RNG and committed. Rust re-verifies it in `tests/golden_vectors.rs`;
//! the Solidity verifier and the TypeScript services assert against the same
//! file in their own test suites. **A diff in this file is a protocol change**
//! and must be treated as one in review.

use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;
use serde::{Deserialize, Serialize};

use crate::ballot::{build_ballot, verify_ballot};
use crate::ctx::ElectionContext;
use crate::curve::{bytes_to_hex, hex32, scalar_to_bytes, u256_from_u64, u256_to_dec};
use crate::digest::{ballot_digest, digest_from_arrays};
use crate::elgamal::keygen;
use crate::json::{BallotJson, CiphertextJson, PointJson, TallyResultJson};
use crate::tally::{fold_ballots, tally, verify_election};
use crate::transcript::keccak256;
use crate::wire::ballot_to_bytes;
use crate::SPEC_ID;

pub const SEED_LABEL: &str = "EVOTE/VECTORS/V1";

pub fn seed() -> [u8; 32] {
    keccak256(SEED_LABEL.as_bytes())
}

// ---------------------------------------------------------------------------
// File format
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VectorsFile {
    pub spec: String,
    pub seed_label: String,
    pub seed: String,
    pub keypair: KeypairJson,
    pub context: ContextJson,
    pub cases: Vec<CaseJson>,
    pub tally: TallyVectorJson,
    pub digest_vector: DigestVectorJson,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct KeypairJson {
    /// Present because these are TEST vectors; never publish a real election sk.
    pub sk: String,
    pub pk: PointJson,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextJson {
    pub chain_id: String,
    pub election_address: String,
    pub election_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaseJson {
    pub name: String,
    pub num_candidates: usize,
    pub choice: usize,
    pub ballot: BallotJson,
    /// Frozen binary wire form (spec §6.2), hex.
    pub ballot_bytes: String,
    /// The Semaphore message (uint256 hex, top byte 0x00).
    pub digest: String,
    /// Per-slot overall Fiat–Shamir challenge `C = c0 + c1 mod r` — the value a
    /// Solidity verifier must recompute from the transcript.
    pub or_overall_challenges: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TallyVectorJson {
    pub num_candidates: usize,
    pub choices: Vec<usize>,
    pub max_count: u64,
    pub ballots: Vec<BallotJson>,
    pub aggregate: Vec<CiphertextJson>,
    pub result: TallyResultJson,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DigestVectorJson {
    /// Cross-implementation anchor: this exact case was generated with
    /// ethers.js AbiCoder + keccak256 + `>> 8n` and is accepted by the
    /// deployed `Election.submitVote` message check (Foundry fixture).
    pub election_id: String,
    pub c1x: Vec<String>,
    pub c1y: Vec<String>,
    pub c2x: Vec<String>,
    pub c2y: Vec<String>,
    pub expected_message_dec: String,
}

pub const ETHERS_EXPECTED_MESSAGE_DEC: &str =
    "213972610649617067069373399888743684462731413117625651409595080255781235253";

// ---------------------------------------------------------------------------
// Deterministic generation (self-checking)
// ---------------------------------------------------------------------------

/// The vector context: anvil chain, a fixed address, election id 1.
pub fn vector_context() -> ElectionContext {
    ElectionContext::new(31337, [0x11; 20], 1)
}

/// Generate the full vector set with the fixed seed. Panics if any generated
/// artifact fails its own verification — vectors are self-checked at birth.
pub fn generate() -> VectorsFile {
    let mut rng = ChaCha20Rng::from_seed(seed());
    let ctx = vector_context();
    let kp = keygen(&mut rng);

    let mut cases = Vec::new();
    for (n, choice) in [(2usize, 0usize), (3, 1), (5, 4)] {
        let ballot = build_ballot(&ctx, choice, n, &kp.pk, &mut rng).expect("params valid");
        verify_ballot(&ctx, n, &ballot, &kp.pk).expect("generated ballot must verify");
        let or_overall = ballot
            .or_proofs
            .iter()
            .map(|p| hex32(&scalar_to_bytes(&(p.b0.c + p.b1.c))))
            .collect();
        cases.push(CaseJson {
            name: format!("n{n}-choice{choice}"),
            num_candidates: n,
            choice,
            ballot: BallotJson::from_ballot(&ballot),
            ballot_bytes: bytes_to_hex(&ballot_to_bytes(&ballot)),
            digest: hex32(&ballot_digest(&ctx.election_id, &ballot.slots)),
            or_overall_challenges: or_overall,
        });
    }

    // Mini election: 3 candidates, choices B,B,A,C → counts [1,2,1].
    let choices = vec![1usize, 1, 0, 2];
    let n = 3usize;
    let ballots: Vec<_> = choices
        .iter()
        .map(|&c| build_ballot(&ctx, c, n, &kp.pk, &mut rng).expect("params valid"))
        .collect();
    let aggregate = fold_ballots(&ballots, n).expect("shapes match");
    let max_count = ballots.len() as u64;
    let result = tally(&ctx, &kp.sk, &aggregate, max_count, &mut rng).expect("counts in range");
    assert_eq!(result.counts, vec![1, 2, 1], "vector tally must be [1,2,1]");
    verify_election(&ctx, &kp.pk, n, &ballots, Some(&aggregate), &result)
        .expect("generated election must verify");

    // Cross-implementation digest anchor.
    let dv = DigestVectorJson {
        election_id: "1".into(),
        c1x: vec!["0x1".into(), "0x2".into()],
        c1y: vec!["0xb".into(), "0xc".into()],
        c2x: vec!["0x15".into(), "0x16".into()],
        c2y: vec!["0x1f".into(), "0x20".into()],
        expected_message_dec: ETHERS_EXPECTED_MESSAGE_DEC.into(),
    };
    let d = digest_from_arrays(
        &u256_from_u64(1),
        &[u256_from_u64(1), u256_from_u64(2)],
        &[u256_from_u64(11), u256_from_u64(12)],
        &[u256_from_u64(21), u256_from_u64(22)],
        &[u256_from_u64(31), u256_from_u64(32)],
    );
    assert_eq!(
        u256_to_dec(&d),
        ETHERS_EXPECTED_MESSAGE_DEC,
        "ethers digest anchor"
    );

    VectorsFile {
        spec: SPEC_ID.into(),
        seed_label: SEED_LABEL.into(),
        seed: hex32(&seed()),
        keypair: KeypairJson {
            sk: crate::curve::scalar_to_hex(&kp.sk),
            pk: PointJson::from_point(&kp.pk),
        },
        context: ContextJson {
            chain_id: "31337".into(),
            election_address: ctx.address_hex(),
            election_id: "1".into(),
        },
        cases,
        tally: TallyVectorJson {
            num_candidates: n,
            choices,
            max_count,
            ballots: ballots.iter().map(BallotJson::from_ballot).collect(),
            aggregate: aggregate
                .iter()
                .map(CiphertextJson::from_ciphertext)
                .collect(),
            result: TallyResultJson::from_result(&result),
        },
        digest_vector: dv,
    }
}

/// The exact bytes written to `vectors/vectors-v1.json` (pretty JSON + trailing newline).
pub fn to_canonical_string(v: &VectorsFile) -> String {
    let mut s = serde_json::to_string_pretty(v).expect("vector serialization cannot fail");
    s.push('\n');
    s
}
