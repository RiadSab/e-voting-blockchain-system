//! The golden-vector contract test (ADR-008).
//!
//! `vectors/vectors-v1.json` is the committed cross-stack anchor: this suite
//! proves the crate still produces and accepts exactly those bytes. The
//! Solidity and TypeScript test suites assert against the same file.

use std::fs;
use std::path::PathBuf;

use ark_ec::Group;

use evote_crypto::ballot::verify_ballot;
use evote_crypto::ctx::ElectionContext;
use evote_crypto::curve::{
    bytes_to_hex, hex32, scalar_from_hex, scalar_to_bytes, u256_from_str, u256_to_dec, G,
};
use evote_crypto::digest::{ballot_digest, digest_from_arrays};
use evote_crypto::tally::verify_election;
use evote_crypto::vectors_format::{
    generate, to_canonical_string, vector_context, VectorsFile, ETHERS_EXPECTED_MESSAGE_DEC,
    SEED_LABEL,
};
use evote_crypto::wire::{ballot_from_bytes, ballot_to_bytes};
use evote_crypto::SPEC_ID;

fn vectors_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("vectors")
        .join("vectors-v1.json")
}

fn load() -> (VectorsFile, String) {
    let raw = fs::read_to_string(vectors_path()).expect(
        "vectors/vectors-v1.json missing — run `cargo run --features vectors --bin gen-vectors`",
    );
    let parsed = serde_json::from_str(&raw).expect("vectors file must parse");
    (parsed, raw)
}

#[test]
fn vectors_file_verifies_completely() {
    let (v, _) = load();

    assert_eq!(v.spec, SPEC_ID);
    assert_eq!(v.seed_label, SEED_LABEL);

    let ctx = ElectionContext::from_strings(
        &v.context.chain_id,
        &v.context.election_address,
        &v.context.election_id,
    )
    .unwrap();
    assert_eq!(
        ctx,
        vector_context(),
        "context in the file must be the canonical vector context"
    );

    let pk = v.keypair.pk.to_point().unwrap();
    let sk = scalar_from_hex(&v.keypair.sk).unwrap();
    assert_eq!(G::generator() * sk, pk, "vector keypair is consistent");

    for case in &v.cases {
        let ballot = case.ballot.to_ballot().unwrap();

        // Proofs verify under the vector context.
        verify_ballot(&ctx, case.num_candidates, &ballot, &pk)
            .unwrap_or_else(|e| panic!("case {}: {e}", case.name));

        // Binary form is byte-exact and round-trips.
        let bytes = ballot_to_bytes(&ballot);
        assert_eq!(
            bytes_to_hex(&bytes),
            case.ballot_bytes,
            "case {}: wire bytes",
            case.name
        );
        assert_eq!(ballot_from_bytes(&bytes).unwrap(), ballot);

        // Digest (the Semaphore message) is byte-exact.
        assert_eq!(
            hex32(&ballot_digest(&ctx.election_id, &ballot.slots)),
            case.digest,
            "case {}: digest",
            case.name
        );

        // The recorded overall OR challenges equal c0 + c1 per slot.
        assert_eq!(case.or_overall_challenges.len(), ballot.or_proofs.len());
        for (i, (p, expect)) in ballot
            .or_proofs
            .iter()
            .zip(&case.or_overall_challenges)
            .enumerate()
        {
            assert_eq!(
                &hex32(&scalar_to_bytes(&(p.b0.c + p.b1.c))),
                expect,
                "case {} slot {i}: overall challenge",
                case.name
            );
        }
    }

    // The mini election: everything re-verifies and the counts are the frozen ones.
    let ballots: Vec<_> = v
        .tally
        .ballots
        .iter()
        .map(|b| b.to_ballot().unwrap())
        .collect();
    let aggregate: Vec<_> = v
        .tally
        .aggregate
        .iter()
        .map(|c| c.to_ciphertext().unwrap())
        .collect();
    let result = v.tally.result.to_result().unwrap();
    let report = verify_election(
        &ctx,
        &pk,
        v.tally.num_candidates,
        &ballots,
        Some(&aggregate),
        &result,
    )
    .expect("vector election must verify end to end");
    assert_eq!(report.counts, vec![1, 2, 1]);
    assert_eq!(result.counts.len(), v.tally.num_candidates);

    // Cross-implementation digest anchor (ethers.js + on-chain fixture).
    let dv = &v.digest_vector;
    assert_eq!(dv.expected_message_dec, ETHERS_EXPECTED_MESSAGE_DEC);
    let arr = |xs: &Vec<String>| -> Vec<[u8; 32]> {
        xs.iter().map(|x| u256_from_str(x).unwrap()).collect()
    };
    let d = digest_from_arrays(
        &u256_from_str(&dv.election_id).unwrap(),
        &arr(&dv.c1x),
        &arr(&dv.c1y),
        &arr(&dv.c2x),
        &arr(&dv.c2y),
    );
    assert_eq!(u256_to_dec(&d), dv.expected_message_dec);
}

#[test]
fn regeneration_is_byte_identical() {
    let (_, raw) = load();
    assert_eq!(
        to_canonical_string(&generate()),
        raw,
        "gen-vectors no longer reproduces the committed file — this is a protocol change; \
         regenerate deliberately and explain the diff in the PR"
    );
}
