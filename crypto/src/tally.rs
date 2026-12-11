//! Homomorphic tally, provably-correct decryption, and full-election
//! verification.
//!
//! ## Decryption-correctness proof (per candidate)
//! For candidate `i` with aggregate `(C1ᵢ, C2ᵢ)`, the tally operator publishes
//! the share `Sᵢ = sk·C1ᵢ` and the count `tᵢ`, plus a Chaum–Pedersen proof of
//! **equal discrete logs**: `log_g(pk) = log_{C1ᵢ}(Sᵢ)` — bases `(g, C1ᵢ)`,
//! publics `(pk, Sᵢ)`, witness `sk`.
//!
//! A verifier (the contract, this module, anyone) then checks
//! `g·tᵢ == C2ᵢ − Sᵢ`. Only the holder of `sk` can produce valid proofs, and
//! no holder of `sk` can prove a wrong count — this is what makes tally
//! publication permissionless and trustless (ADR-006).
//!
//! Challenge (docs/plan/04-cryptography.md §5):
//! `c = keccak256( TAG_DEC ‖ ctx ‖ i ‖ pk ‖ C1ᵢ ‖ C2ᵢ ‖ Sᵢ ‖ t1 ‖ t2 ) mod r`.

use ark_ec::Group;
use rand::{CryptoRng, RngCore};

use crate::ballot::{verify_ballot, Ballot};
use crate::ctx::ElectionContext;
use crate::curve::{Scalar, G};
use crate::elgamal::{bsgs_dlog, decryption_share, Ciphertext};
use crate::error::{CryptoError, VerifyFailure};
use crate::sigma::{cp_prove, cp_verify, CpProof};
use crate::transcript::{Transcript, DOMAIN_DEC};

/// The publishable tally: per-candidate shares, proofs, and plaintext counts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TallyResult {
    pub shares: Vec<G>,
    pub proofs: Vec<CpProof>,
    pub counts: Vec<u64>,
}

/// Fold already-verified ballots into the per-candidate encrypted aggregate.
pub fn fold_ballots(
    ballots: &[Ballot],
    num_candidates: usize,
) -> Result<Vec<Ciphertext>, VerifyFailure> {
    let mut agg = vec![Ciphertext::zero(); num_candidates];
    for b in ballots {
        if b.slots.len() != num_candidates {
            return Err(VerifyFailure::SlotCount {
                expected: num_candidates,
                got: b.slots.len(),
            });
        }
        for (a, ct) in agg.iter_mut().zip(&b.slots) {
            *a = a.add(ct);
        }
    }
    Ok(agg)
}

#[allow(clippy::too_many_arguments)] // parameters mirror the frozen transcript order 1:1
fn dec_challenge(
    ctx: &ElectionContext,
    i: u64,
    pk: &G,
    c1: &G,
    c2: &G,
    share: &G,
    a1: &G,
    a2: &G,
) -> Scalar {
    Transcript::new(DOMAIN_DEC, ctx)
        .index(i)
        .point(pk)
        .point(c1)
        .point(c2)
        .point(share)
        .point(a1)
        .point(a2)
        .challenge()
}

/// Produce the share and correctness proof for one candidate's aggregate.
pub fn prove_decryption<R: RngCore + CryptoRng>(
    ctx: &ElectionContext,
    i: u64,
    sk: &Scalar,
    aggregate: &Ciphertext,
    rng: &mut R,
) -> (G, CpProof) {
    let g = G::generator();
    let pk = g * sk;
    let share = decryption_share(&aggregate.c1, sk);
    let proof = cp_prove(&g, &aggregate.c1, sk, rng, |a1, a2| {
        dec_challenge(ctx, i, &pk, &aggregate.c1, &aggregate.c2, &share, a1, a2)
    });
    (share, proof)
}

/// Verify one candidate's decryption proof and claimed count.
pub fn verify_decryption(
    ctx: &ElectionContext,
    i: u64,
    pk: &G,
    aggregate: &Ciphertext,
    share: &G,
    proof: &CpProof,
    count: u64,
) -> Result<(), VerifyFailure> {
    let g = G::generator();
    let ok = cp_verify(&g, &aggregate.c1, pk, share, proof, |a1, a2| {
        dec_challenge(ctx, i, pk, &aggregate.c1, &aggregate.c2, share, a1, a2)
    });
    if !ok {
        return Err(VerifyFailure::DecryptionProof(i as usize));
    }
    if g * Scalar::from(count) != aggregate.c2 - *share {
        return Err(VerifyFailure::WrongCount(i as usize));
    }
    Ok(())
}

/// Decrypt the aggregates and produce the full provable tally.
///
/// `max_count` bounds the discrete-log search — use the number of accepted
/// ballots (or registered voters).
pub fn tally<R: RngCore + CryptoRng>(
    ctx: &ElectionContext,
    sk: &Scalar,
    aggregates: &[Ciphertext],
    max_count: u64,
    rng: &mut R,
) -> Result<TallyResult, CryptoError> {
    let mut shares = Vec::with_capacity(aggregates.len());
    let mut proofs = Vec::with_capacity(aggregates.len());
    let mut counts = Vec::with_capacity(aggregates.len());
    for (i, agg) in aggregates.iter().enumerate() {
        let (share, proof) = prove_decryption(ctx, i as u64, sk, agg, rng);
        let m = agg.c2 - share; // g·count
        let count = bsgs_dlog(&m, max_count).ok_or(CryptoError::CountNotFound(max_count))?;
        shares.push(share);
        proofs.push(proof);
        counts.push(count);
    }
    Ok(TallyResult {
        shares,
        proofs,
        counts,
    })
}

/// Verify a published tally against the aggregates (per-candidate proof +
/// count check). This is exactly what the contract's `publishTally` runs.
pub fn verify_tally(
    ctx: &ElectionContext,
    pk: &G,
    aggregates: &[Ciphertext],
    result: &TallyResult,
) -> Result<(), VerifyFailure> {
    let n = aggregates.len();
    if result.shares.len() != n || result.proofs.len() != n || result.counts.len() != n {
        return Err(VerifyFailure::TallyShape);
    }
    for (i, agg) in aggregates.iter().enumerate() {
        verify_decryption(
            ctx,
            i as u64,
            pk,
            agg,
            &result.shares[i],
            &result.proofs[i],
            result.counts[i],
        )?;
    }
    Ok(())
}

/// Outcome of a full universal verification pass.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ElectionReport {
    pub ballots_verified: usize,
    pub num_candidates: usize,
    pub counts: Vec<u64>,
    /// True when a claimed (e.g. on-chain) aggregate was supplied and matched
    /// the recomputed fold.
    pub aggregate_cross_checked: bool,
}

/// The auditor's entry point: re-verify **everything** from public data.
///
/// 1. every ballot's OR + sum proofs,
/// 2. the homomorphic fold (compared against `claimed_aggregate` — e.g. the
///    on-chain accumulator — when provided),
/// 3. the decryption proofs and claimed counts.
pub fn verify_election(
    ctx: &ElectionContext,
    pk: &G,
    num_candidates: usize,
    ballots: &[Ballot],
    claimed_aggregate: Option<&[Ciphertext]>,
    result: &TallyResult,
) -> Result<ElectionReport, VerifyFailure> {
    for (idx, b) in ballots.iter().enumerate() {
        verify_ballot(ctx, num_candidates, b, pk).map_err(|e| VerifyFailure::Ballot {
            ballot: idx,
            source: Box::new(e),
        })?;
    }
    let fold = fold_ballots(ballots, num_candidates)?;
    if let Some(claimed) = claimed_aggregate {
        if claimed.len() != num_candidates {
            return Err(VerifyFailure::TallyShape);
        }
        for (i, (a, b)) in fold.iter().zip(claimed).enumerate() {
            if a != b {
                return Err(VerifyFailure::AggregateMismatch(i));
            }
        }
    }
    verify_tally(ctx, pk, &fold, result)?;
    Ok(ElectionReport {
        ballots_verified: ballots.len(),
        num_candidates,
        counts: result.counts.clone(),
        aggregate_cross_checked: claimed_aggregate.is_some(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ballot::build_ballot;
    use crate::elgamal::keygen;
    use rand::thread_rng;

    fn ctx() -> ElectionContext {
        ElectionContext::new(31337, [3; 20], 9)
    }

    #[test]
    fn full_election_round_trip() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let c = ctx();
        let n = 3;
        // choices: B, B, A, C, B -> [1, 3, 1]
        let choices = [1usize, 1, 0, 2, 1];
        let ballots: Vec<Ballot> = choices
            .iter()
            .map(|&ch| build_ballot(&c, ch, n, &kp.pk, &mut rng).unwrap())
            .collect();

        let agg = fold_ballots(&ballots, n).unwrap();
        let result = tally(&c, &kp.sk, &agg, ballots.len() as u64, &mut rng).unwrap();
        assert_eq!(result.counts, vec![1, 3, 1]);

        verify_tally(&c, &kp.pk, &agg, &result).unwrap();
        let report = verify_election(&c, &kp.pk, n, &ballots, Some(&agg), &result).unwrap();
        assert_eq!(report.counts, vec![1, 3, 1]);
        assert!(report.aggregate_cross_checked);
    }

    #[test]
    fn wrong_count_rejected() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let c = ctx();
        let ballots = vec![build_ballot(&c, 0, 2, &kp.pk, &mut rng).unwrap()];
        let agg = fold_ballots(&ballots, 2).unwrap();
        let mut result = tally(&c, &kp.sk, &agg, 1, &mut rng).unwrap();
        result.counts[0] += 1; // lie about the winner's count
        assert_eq!(
            verify_tally(&c, &kp.pk, &agg, &result),
            Err(VerifyFailure::WrongCount(0))
        );
    }

    #[test]
    fn wrong_share_rejected() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let c = ctx();
        let ballots = vec![build_ballot(&c, 1, 2, &kp.pk, &mut rng).unwrap()];
        let agg = fold_ballots(&ballots, 2).unwrap();
        let mut result = tally(&c, &kp.sk, &agg, 1, &mut rng).unwrap();
        result.shares[1] = G::generator(); // proof no longer matches the share
        assert_eq!(
            verify_tally(&c, &kp.pk, &agg, &result),
            Err(VerifyFailure::DecryptionProof(1))
        );
    }

    #[test]
    fn proof_bound_to_candidate_index() {
        // A valid proof for candidate 0 must not verify at candidate 1's index,
        // even against identical aggregates.
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let c = ctx();
        let (ct, _) = crate::elgamal::encrypt(1, &kp.pk, &mut rng);
        let (share, proof) = prove_decryption(&c, 0, &kp.sk, &ct, &mut rng);
        verify_decryption(&c, 0, &kp.pk, &ct, &share, &proof, 1).unwrap();
        assert_eq!(
            verify_decryption(&c, 1, &kp.pk, &ct, &share, &proof, 1),
            Err(VerifyFailure::DecryptionProof(1))
        );
    }

    #[test]
    fn dropped_ballot_detected_by_aggregate_cross_check() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let c = ctx();
        let ballots: Vec<Ballot> = (0..3)
            .map(|i| build_ballot(&c, i % 2, 2, &kp.pk, &mut rng).unwrap())
            .collect();
        let full_agg = fold_ballots(&ballots, 2).unwrap();

        // Tally operator "loses" one ballot but claims the full aggregate.
        let censored = &ballots[..2];
        let censored_agg = fold_ballots(censored, 2).unwrap();
        let result = tally(&c, &kp.sk, &censored_agg, 2, &mut rng).unwrap();

        let err = verify_election(&c, &kp.pk, 2, censored, Some(&full_agg), &result).unwrap_err();
        assert!(matches!(err, VerifyFailure::AggregateMismatch(_)));
    }
}
