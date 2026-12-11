//! Cross-module integration tests: the full election pipeline with every
//! serialization boundary exercised in the middle, plus determinism and
//! decode-hardening checks that span modules.

use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;

use evote_crypto::abi::ballot_to_abi;
use evote_crypto::ballot::{build_ballot, verify_ballot};
use evote_crypto::ctx::ElectionContext;
use evote_crypto::curve::hex_to_fixed;
use evote_crypto::digest::ballot_digest;
use evote_crypto::elgamal::keygen;
use evote_crypto::error::CryptoError;
use evote_crypto::json::{ballot_from_json, ballot_to_json};
use evote_crypto::tally::{fold_ballots, tally, verify_election};
use evote_crypto::wire::{ballot_from_bytes, ballot_to_bytes};

fn ctx() -> ElectionContext {
    ElectionContext::new(11155111, [0xC0; 20], 5)
}

/// The whole life of an election, crossing every wire format on the way:
/// build → binary → JSON → verify → fold → tally → universal verification.
#[test]
fn full_pipeline_through_all_serialization_boundaries() {
    let mut rng = rand::thread_rng();
    let c = ctx();
    let kp = keygen(&mut rng);
    let n = 4;
    let choices = [0usize, 2, 2, 3, 2, 1];

    let mut ballots = Vec::new();
    for &choice in &choices {
        let b = build_ballot(&c, choice, n, &kp.pk, &mut rng).unwrap();

        // Voter → relayer: JSON; relayer → chain: ABI view; auditor: binary.
        let json = ballot_to_json(&b);
        let from_json = ballot_from_json(&json).unwrap();
        let bytes = ballot_to_bytes(&from_json);
        let from_bytes = ballot_from_bytes(&bytes).unwrap();
        assert_eq!(from_bytes, b);

        // ABI view is shape-consistent with the ballot.
        let abi = ballot_to_abi(&from_bytes);
        assert_eq!(abi.c1x.len(), n);
        assert_eq!(abi.slot_proofs.len(), n);

        // Digest is stable across the round trips.
        assert_eq!(
            ballot_digest(&c.election_id, &b.slots),
            ballot_digest(&c.election_id, &from_bytes.slots)
        );

        verify_ballot(&c, n, &from_bytes, &kp.pk).unwrap();
        ballots.push(from_bytes);
    }

    let aggregate = fold_ballots(&ballots, n).unwrap();
    let result = tally(&c, &kp.sk, &aggregate, ballots.len() as u64, &mut rng).unwrap();
    assert_eq!(result.counts, vec![1, 1, 3, 1]);

    let report = verify_election(&c, &kp.pk, n, &ballots, Some(&aggregate), &result).unwrap();
    assert_eq!(report.ballots_verified, choices.len());
    assert!(report.aggregate_cross_checked);
}

/// Same seed ⇒ byte-identical ballots (the property the golden vectors rely on).
#[test]
fn seeded_generation_is_deterministic() {
    let c = ctx();
    let make = || {
        let mut rng = ChaCha20Rng::seed_from_u64(7);
        let kp = keygen(&mut rng);
        let b = build_ballot(&c, 1, 3, &kp.pk, &mut rng).unwrap();
        ballot_to_bytes(&b)
    };
    assert_eq!(make(), make());
}

/// A non-canonical scalar (>= r) inside an otherwise valid ballot must be
/// rejected at DECODE time — the anti-malleability rule.
#[test]
fn non_canonical_scalar_rejected_at_decode() {
    let mut rng = rand::thread_rng();
    let c = ctx();
    let kp = keygen(&mut rng);
    let b = build_ballot(&c, 0, 2, &kp.pk, &mut rng).unwrap();
    let mut bytes = ballot_to_bytes(&b);

    // Offset of slot 0's branch-0 challenge scalar: header(3) + slots(2*128) + a1(64) + a2(64).
    let c_off = 3 + 2 * 128 + 64 + 64;
    let r_bytes =
        hex_to_fixed::<32>("0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001")
            .unwrap(); // the scalar order r: encodes 0 non-canonically
    bytes[c_off..c_off + 32].copy_from_slice(&r_bytes);
    assert_eq!(
        ballot_from_bytes(&bytes),
        Err(CryptoError::NonCanonicalScalar)
    );
}

/// Ballots are useless under any other public key (statement binding sanity).
#[test]
fn ballot_bound_to_public_key() {
    let mut rng = rand::thread_rng();
    let c = ctx();
    let kp = keygen(&mut rng);
    let other = keygen(&mut rng);
    let b = build_ballot(&c, 1, 2, &kp.pk, &mut rng).unwrap();
    assert!(verify_ballot(&c, 2, &b, &other.pk).is_err());
}
