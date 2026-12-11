//! One-hot ballots: n ciphertexts (one per candidate), a 0/1 OR-proof per
//! slot, and one sum-to-1 proof over the homomorphic aggregate of the slots.
//!
//! Both proof families are required (either alone is insufficient):
//! - OR-proofs alone admit `[1,1,0]` (two votes) and `[0,0,0]` (empty);
//! - the sum proof alone admits `[2,−1,0]` (sums to 1, garbage entries).
//!
//! ## Sum-to-1 proof
//! Let `(C1, C2) = Σᵢ (c1ᵢ, c2ᵢ)` and `B = Σᵢ βᵢ`. If every slot is honest,
//! `C1 = g·B` and `C2 = g·(Σ mᵢ) + pk·B`. The statement "Σ mᵢ = 1" is the
//! Chaum–Pedersen statement `C1 = g·B ∧ (C2 − g) = pk·B`.
//! Challenge (docs/plan/04-cryptography.md §5, hashing the *raw* aggregate):
//! `C = keccak256( TAG_SUM ‖ ctx ‖ pk ‖ C1 ‖ C2 ‖ a1 ‖ a2 ) mod r`.
//!
//! v2 note: extending to sum-to-k (approval voting) MUST add the target `k`
//! into the transcript; v1 freezes the target at 1 and keeps it implicit.

use ark_ec::Group;
use ark_ff::UniformRand;
use ark_std::Zero;
use rand::{CryptoRng, RngCore};

use crate::ctx::ElectionContext;
use crate::curve::{Scalar, G};
use crate::elgamal::{encrypt_with_randomness, Ciphertext};
use crate::error::{CryptoError, VerifyFailure};
use crate::sigma::{cp_prove, cp_verify, or_prove, or_verify, CpProof, OrProof};
use crate::transcript::{Transcript, DOMAIN_SUM};

/// Bounds mirrored by the on-chain verifier (`MAX` bounds `submitVote` gas).
pub const MIN_CANDIDATES: usize = 2;
pub const MAX_CANDIDATES: usize = 32;

/// A complete encrypted ballot with validity proofs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ballot {
    pub slots: Vec<Ciphertext>,
    pub or_proofs: Vec<OrProof>,
    pub sum_proof: CpProof,
}

impl Ballot {
    pub fn num_candidates(&self) -> usize {
        self.slots.len()
    }

    /// Homomorphic sum of all slots.
    pub fn aggregate(&self) -> Ciphertext {
        self.slots
            .iter()
            .fold(Ciphertext::zero(), |acc, ct| acc.add(ct))
    }
}

fn sum_challenge(ctx: &ElectionContext, pk: &G, agg_c1: &G, agg_c2: &G, a1: &G, a2: &G) -> Scalar {
    Transcript::new(DOMAIN_SUM, ctx)
        .point(pk)
        .point(agg_c1)
        .point(agg_c2)
        .point(a1)
        .point(a2)
        .challenge()
}

/// Prove the aggregate `(C1, C2)` encrypts exactly 1, knowing `B = Σ βᵢ`.
pub fn prove_sum_one<R: RngCore + CryptoRng>(
    ctx: &ElectionContext,
    beta_sum: &Scalar,
    agg_c1: &G,
    agg_c2: &G,
    pk: &G,
    rng: &mut R,
) -> CpProof {
    let g = G::generator();
    cp_prove(&g, pk, beta_sum, rng, |a1, a2| {
        sum_challenge(ctx, pk, agg_c1, agg_c2, a1, a2)
    })
}

pub fn verify_sum_one(
    ctx: &ElectionContext,
    proof: &CpProof,
    agg_c1: &G,
    agg_c2: &G,
    pk: &G,
) -> bool {
    let g = G::generator();
    let v = *agg_c2 - g; // the "−g·1" adjustment: public for the second equation
    cp_verify(&g, pk, agg_c1, &v, proof, |a1, a2| {
        sum_challenge(ctx, pk, agg_c1, agg_c2, a1, a2)
    })
}

/// Build a one-hot ballot voting for `choice` among `num_candidates`.
pub fn build_ballot<R: RngCore + CryptoRng>(
    ctx: &ElectionContext,
    choice: usize,
    num_candidates: usize,
    pk: &G,
    rng: &mut R,
) -> Result<Ballot, CryptoError> {
    if !(MIN_CANDIDATES..=MAX_CANDIDATES).contains(&num_candidates) {
        return Err(CryptoError::CandidateCountOutOfRange(num_candidates));
    }
    if choice >= num_candidates {
        return Err(CryptoError::ChoiceOutOfRange {
            choice,
            candidates: num_candidates,
        });
    }

    let mut slots = Vec::with_capacity(num_candidates);
    let mut or_proofs = Vec::with_capacity(num_candidates);
    let mut beta_sum = Scalar::zero();

    for i in 0..num_candidates {
        let vote = u64::from(i == choice);
        let beta = Scalar::rand(rng); // fresh β per slot — reuse would leak vote differences
        let ct = encrypt_with_randomness(vote, &beta, pk);
        or_proofs.push(or_prove(
            ctx, i as u64, vote, &beta, &ct.c1, &ct.c2, pk, rng,
        ));
        slots.push(ct);
        beta_sum += beta;
    }

    let agg = slots.iter().fold(Ciphertext::zero(), |acc, ct| acc.add(ct));
    let sum_proof = prove_sum_one(ctx, &beta_sum, &agg.c1, &agg.c2, pk, rng);

    Ok(Ballot {
        slots,
        or_proofs,
        sum_proof,
    })
}

/// Verify a ballot completely: shape, every slot 0/1, aggregate sums to 1.
///
/// `expected_candidates` comes from the election definition, never from the
/// ballot itself.
pub fn verify_ballot(
    ctx: &ElectionContext,
    expected_candidates: usize,
    ballot: &Ballot,
    pk: &G,
) -> Result<(), VerifyFailure> {
    if ballot.slots.len() != expected_candidates {
        return Err(VerifyFailure::SlotCount {
            expected: expected_candidates,
            got: ballot.slots.len(),
        });
    }
    if ballot.or_proofs.len() != ballot.slots.len() {
        return Err(VerifyFailure::ProofCount);
    }
    for (i, (ct, proof)) in ballot.slots.iter().zip(&ballot.or_proofs).enumerate() {
        if !or_verify(ctx, i as u64, proof, &ct.c1, &ct.c2, pk) {
            return Err(VerifyFailure::OrProof(i));
        }
    }
    let agg = ballot.aggregate();
    if !verify_sum_one(ctx, &ballot.sum_proof, &agg.c1, &agg.c2, pk) {
        return Err(VerifyFailure::SumProof);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::elgamal::keygen;
    use rand::thread_rng;

    fn ctx() -> ElectionContext {
        ElectionContext::new(31337, [7; 20], 42)
    }

    #[test]
    fn valid_ballots_verify_for_every_choice() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        for n in [2usize, 3, 5] {
            for choice in 0..n {
                let b = build_ballot(&ctx(), choice, n, &kp.pk, &mut rng).unwrap();
                verify_ballot(&ctx(), n, &b, &kp.pk).unwrap();
            }
        }
    }

    #[test]
    fn bounds_are_enforced() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        assert!(matches!(
            build_ballot(&ctx(), 0, 1, &kp.pk, &mut rng),
            Err(CryptoError::CandidateCountOutOfRange(1))
        ));
        assert!(matches!(
            build_ballot(&ctx(), 0, 33, &kp.pk, &mut rng),
            Err(CryptoError::CandidateCountOutOfRange(33))
        ));
        assert!(matches!(
            build_ballot(&ctx(), 3, 3, &kp.pk, &mut rng),
            Err(CryptoError::ChoiceOutOfRange { .. })
        ));
    }

    #[test]
    fn double_vote_ballot_rejected_by_sum_proof() {
        // Hand-craft [1,1,0]: every OR-proof is individually valid, sum = 2.
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let c = ctx();

        let votes = [1u64, 1, 0];
        let mut slots = Vec::new();
        let mut or_proofs = Vec::new();
        let mut beta_sum = Scalar::zero();
        for (i, &v) in votes.iter().enumerate() {
            let beta = Scalar::rand(&mut rng);
            let ct = encrypt_with_randomness(v, &beta, &kp.pk);
            or_proofs.push(or_prove(
                &c, i as u64, v, &beta, &ct.c1, &ct.c2, &kp.pk, &mut rng,
            ));
            slots.push(ct);
            beta_sum += beta;
        }
        let agg = slots.iter().fold(Ciphertext::zero(), |a, ct| a.add(ct));
        let sum_proof = prove_sum_one(&c, &beta_sum, &agg.c1, &agg.c2, &kp.pk, &mut rng);
        let ballot = Ballot {
            slots,
            or_proofs,
            sum_proof,
        };

        assert_eq!(
            verify_ballot(&c, 3, &ballot, &kp.pk),
            Err(VerifyFailure::SumProof)
        );
    }

    #[test]
    fn empty_ballot_rejected_by_sum_proof() {
        // [0,0,0]: valid OR-proofs, sum = 0 ≠ 1.
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let c = ctx();

        let mut slots = Vec::new();
        let mut or_proofs = Vec::new();
        let mut beta_sum = Scalar::zero();
        for i in 0..3u64 {
            let beta = Scalar::rand(&mut rng);
            let ct = encrypt_with_randomness(0, &beta, &kp.pk);
            or_proofs.push(or_prove(&c, i, 0, &beta, &ct.c1, &ct.c2, &kp.pk, &mut rng));
            slots.push(ct);
            beta_sum += beta;
        }
        let agg = slots.iter().fold(Ciphertext::zero(), |a, ct| a.add(ct));
        let sum_proof = prove_sum_one(&c, &beta_sum, &agg.c1, &agg.c2, &kp.pk, &mut rng);
        let ballot = Ballot {
            slots,
            or_proofs,
            sum_proof,
        };

        assert_eq!(
            verify_ballot(&c, 3, &ballot, &kp.pk),
            Err(VerifyFailure::SumProof)
        );
    }

    #[test]
    fn slot_proof_transplant_rejected() {
        // Swap the OR-proofs of two zero-slots: ciphertexts differ, and even if
        // they matched, the slot-index binding kills the transplant.
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let c = ctx();
        let mut b = build_ballot(&c, 0, 3, &kp.pk, &mut rng).unwrap();
        b.or_proofs.swap(1, 2); // slots 1 and 2 both encrypt 0
        assert!(matches!(
            verify_ballot(&c, 3, &b, &kp.pk),
            Err(VerifyFailure::OrProof(_))
        ));
    }

    #[test]
    fn cross_election_ballot_replay_rejected() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let b = build_ballot(&ctx(), 1, 3, &kp.pk, &mut rng).unwrap();
        let other = ElectionContext::new(31337, [7; 20], 43);
        assert!(verify_ballot(&other, 3, &b, &kp.pk).is_err());
    }

    #[test]
    fn wrong_expected_count_rejected() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let b = build_ballot(&ctx(), 1, 3, &kp.pk, &mut rng).unwrap();
        assert_eq!(
            verify_ballot(&ctx(), 4, &b, &kp.pk),
            Err(VerifyFailure::SlotCount {
                expected: 4,
                got: 3
            })
        );
    }
}
