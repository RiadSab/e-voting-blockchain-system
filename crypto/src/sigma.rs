//! Sigma proofs: the generic Chaum–Pedersen core and the disjunctive (CDS94)
//! 0/1 OR-proof.
//!
//! ## Chaum–Pedersen (equal discrete logs)
//! Statement: `u = base1·w  ∧  v = base2·w` for a secret witness `w`.
//! One random `ρ` commits on *both* bases (`a1 = base1·ρ`, `a2 = base2·ρ`) —
//! sharing ρ is what links the two equations — and one response
//! `z = ρ + c·w` satisfies both verification equations:
//! `base1·z == a1 + u·c` and `base2·z == a2 + v·c`.
//!
//! ## 0/1 OR-proof (disjunctive Chaum–Pedersen)
//! Statement for an ElGamal ciphertext `(c1, c2)` under `pk`:
//! ∃β: `c1 = g·β ∧ (c2 − g·v) = pk·β` for `v = 0` **or** `v = 1` — i.e. the
//! ciphertext encrypts 0 or 1, without revealing which.
//!
//! The honest branch is proven normally; the false branch is *simulated* by
//! picking its challenge and response first and back-solving the commitments.
//! Soundness comes from forcing the two branch challenges to sum to the
//! Fiat–Shamir challenge over the whole transcript: only one branch can be
//! simulated once the transcript is fixed.

use ark_ec::Group;
use ark_ff::UniformRand;
use rand::{CryptoRng, RngCore};

use crate::ctx::ElectionContext;
use crate::curve::{Scalar, G};
use crate::transcript::{Transcript, DOMAIN_OR};

// ---------------------------------------------------------------------------
// Generic Chaum–Pedersen
// ---------------------------------------------------------------------------

/// A Chaum–Pedersen transcript proof `(a1, a2, c, z)`.
///
/// `c` is redundant for context-bound verifiers (they recompute it) but is
/// part of the frozen wire format: carrying it lets every layer fail loudly on
/// encoding drift instead of producing a mysteriously wrong challenge.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CpProof {
    pub a1: G,
    pub a2: G,
    pub c: Scalar,
    pub z: Scalar,
}

/// Prove `u = base1·w ∧ v = base2·w`. The challenge closure receives the two
/// commitments and must hash the full statement (bases, publics, context).
pub(crate) fn cp_prove<R, F>(
    base1: &G,
    base2: &G,
    witness: &Scalar,
    rng: &mut R,
    challenge: F,
) -> CpProof
where
    R: RngCore + CryptoRng,
    F: FnOnce(&G, &G) -> Scalar,
{
    let rho = Scalar::rand(rng);
    let a1 = *base1 * rho;
    let a2 = *base2 * rho;
    let c = challenge(&a1, &a2);
    let z = rho + c * witness;
    CpProof { a1, a2, c, z }
}

/// Verify a Chaum–Pedersen proof against publics `(u, v)`.
pub(crate) fn cp_verify<F>(
    base1: &G,
    base2: &G,
    u: &G,
    v: &G,
    proof: &CpProof,
    challenge: F,
) -> bool
where
    F: FnOnce(&G, &G) -> Scalar,
{
    let c = challenge(&proof.a1, &proof.a2);
    if c != proof.c {
        return false;
    }
    *base1 * proof.z == proof.a1 + *u * c && *base2 * proof.z == proof.a2 + *v * c
}

// ---------------------------------------------------------------------------
// 0/1 OR-proof
// ---------------------------------------------------------------------------

/// One branch of the OR-proof: commitments on both bases, this branch's
/// challenge share, and its response.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OrBranch {
    pub a1: G,
    pub a2: G,
    pub c: Scalar,
    pub z: Scalar,
}

/// Proof that a ciphertext encrypts 0 OR 1 (branch 0 = "encrypts 0",
/// branch 1 = "encrypts 1"), without revealing which.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OrProof {
    pub b0: OrBranch,
    pub b1: OrBranch,
}

/// Fiat–Shamir challenge over the full OR transcript
/// (docs/plan/04-cryptography.md §5):
/// `C = keccak256( TAG_OR ‖ ctx ‖ slot ‖ pk ‖ c1 ‖ c2 ‖ a1₀ ‖ a2₀ ‖ a1₁ ‖ a2₁ ) mod r`.
#[allow(clippy::too_many_arguments)] // parameters mirror the frozen transcript order 1:1
fn or_challenge(
    ctx: &ElectionContext,
    slot: u64,
    pk: &G,
    c1: &G,
    c2: &G,
    a10: &G,
    a20: &G,
    a11: &G,
    a21: &G,
) -> Scalar {
    Transcript::new(DOMAIN_OR, ctx)
        .index(slot)
        .point(pk)
        .point(c1)
        .point(c2)
        .point(a10)
        .point(a20)
        .point(a11)
        .point(a21)
        .challenge()
}

/// Simulate a false branch: pick `(c, z)` first, back-solve the commitments so
/// the verification equations hold. Statement point `m = c2 − g·v`.
fn simulate_branch<R: RngCore + CryptoRng>(c1: &G, m: &G, pk: &G, rng: &mut R) -> OrBranch {
    let g = G::generator();
    let c = Scalar::rand(rng);
    let z = Scalar::rand(rng);
    OrBranch {
        a1: g * z - *c1 * c,
        a2: *pk * z - *m * c,
        c,
        z,
    }
}

/// Prove `vote ∈ {0,1}` for ciphertext `(c1, c2) = (g·β, g·vote + pk·β)`.
///
/// Proving a *false* statement (vote ∉ {0,1}, or β not the real randomness)
/// yields a proof that fails verification — this is exercised by tests, not an
/// error path.
#[allow(clippy::too_many_arguments)] // statement + witness + context; grouping would obscure the spec mapping
pub fn or_prove<R: RngCore + CryptoRng>(
    ctx: &ElectionContext,
    slot: u64,
    vote: u64,
    beta: &Scalar,
    c1: &G,
    c2: &G,
    pk: &G,
    rng: &mut R,
) -> OrProof {
    let g = G::generator();
    let m0 = *c2; //          branch 0 statement point: c2 − g·0
    let m1 = *c2 - g; //      branch 1 statement point: c2 − g·1

    // Honest commitment for the true branch.
    let rho = Scalar::rand(rng);
    let honest_a1 = g * rho;
    let honest_a2 = *pk * rho;

    if vote == 0 {
        let fake = simulate_branch(c1, &m1, pk, rng);
        let big_c = or_challenge(
            ctx, slot, pk, c1, c2, &honest_a1, &honest_a2, &fake.a1, &fake.a2,
        );
        let c0 = big_c - fake.c;
        let z0 = rho + c0 * beta;
        OrProof {
            b0: OrBranch {
                a1: honest_a1,
                a2: honest_a2,
                c: c0,
                z: z0,
            },
            b1: fake,
        }
    } else {
        let fake = simulate_branch(c1, &m0, pk, rng);
        let big_c = or_challenge(
            ctx, slot, pk, c1, c2, &fake.a1, &fake.a2, &honest_a1, &honest_a2,
        );
        let c1_ch = big_c - fake.c;
        let z1 = rho + c1_ch * beta;
        OrProof {
            b0: fake,
            b1: OrBranch {
                a1: honest_a1,
                a2: honest_a2,
                c: c1_ch,
                z: z1,
            },
        }
    }
}

/// Verify: challenge shares sum to the recomputed Fiat–Shamir challenge, and
/// both branches' Chaum–Pedersen equations hold against their statement points.
pub fn or_verify(
    ctx: &ElectionContext,
    slot: u64,
    proof: &OrProof,
    c1: &G,
    c2: &G,
    pk: &G,
) -> bool {
    let g = G::generator();
    let b0 = &proof.b0;
    let b1 = &proof.b1;

    let big_c = or_challenge(ctx, slot, pk, c1, c2, &b0.a1, &b0.a2, &b1.a1, &b1.a2);
    if b0.c + b1.c != big_c {
        return false;
    }

    let m0 = *c2;
    let m1 = *c2 - g;
    let ok0 = g * b0.z == b0.a1 + *c1 * b0.c && *pk * b0.z == b0.a2 + m0 * b0.c;
    let ok1 = g * b1.z == b1.a1 + *c1 * b1.c && *pk * b1.z == b1.a2 + m1 * b1.c;
    ok0 && ok1
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::elgamal::{encrypt_with_randomness, keygen};
    use rand::thread_rng;

    fn setup(vote: u64) -> (ElectionContext, Scalar, G, G, G) {
        let mut rng = thread_rng();
        let ctx = ElectionContext::new(31337, [1; 20], 1);
        let kp = keygen(&mut rng);
        let beta = Scalar::rand(&mut rng);
        let ct = encrypt_with_randomness(vote, &beta, &kp.pk);
        (ctx, beta, ct.c1, ct.c2, kp.pk)
    }

    #[test]
    fn valid_zero_and_one_verify() {
        let mut rng = thread_rng();
        for vote in [0u64, 1] {
            let (ctx, beta, c1, c2, pk) = setup(vote);
            let p = or_prove(&ctx, 3, vote, &beta, &c1, &c2, &pk, &mut rng);
            assert!(or_verify(&ctx, 3, &p, &c1, &c2, &pk));
        }
    }

    #[test]
    fn invalid_vote_cannot_prove() {
        // vote = 5: neither branch is true; no honest branch exists.
        let mut rng = thread_rng();
        let (ctx, beta, c1, c2, pk) = setup(5);
        let p = or_prove(&ctx, 0, 1, &beta, &c1, &c2, &pk, &mut rng);
        assert!(!or_verify(&ctx, 0, &p, &c1, &c2, &pk));
    }

    #[test]
    fn context_bindings_reject_transplants() {
        let mut rng = thread_rng();
        let (ctx, beta, c1, c2, pk) = setup(1);
        let p = or_prove(&ctx, 2, 1, &beta, &c1, &c2, &pk, &mut rng);
        assert!(or_verify(&ctx, 2, &p, &c1, &c2, &pk));

        // Wrong slot index.
        assert!(!or_verify(&ctx, 3, &p, &c1, &c2, &pk));
        // Wrong chain.
        let other_chain = ElectionContext::new(1, [1; 20], 1);
        assert!(!or_verify(&other_chain, 2, &p, &c1, &c2, &pk));
        // Wrong election contract.
        let other_addr = ElectionContext::new(31337, [9; 20], 1);
        assert!(!or_verify(&other_addr, 2, &p, &c1, &c2, &pk));
        // Wrong election id.
        let other_id = ElectionContext::new(31337, [1; 20], 2);
        assert!(!or_verify(&other_id, 2, &p, &c1, &c2, &pk));
    }

    #[test]
    fn tampered_fields_fail() {
        let mut rng = thread_rng();
        let (ctx, beta, c1, c2, pk) = setup(0);
        let p = or_prove(&ctx, 0, 0, &beta, &c1, &c2, &pk, &mut rng);

        let mut t = p.clone();
        t.b0.z += Scalar::from(1u64);
        assert!(!or_verify(&ctx, 0, &t, &c1, &c2, &pk));

        let mut t = p.clone();
        t.b1.c += Scalar::from(1u64);
        assert!(!or_verify(&ctx, 0, &t, &c1, &c2, &pk));

        let mut t = p.clone();
        t.b0.a1 = G::generator();
        assert!(!or_verify(&ctx, 0, &t, &c1, &c2, &pk));

        // Wrong public key.
        let other = keygen(&mut rng);
        assert!(!or_verify(&ctx, 0, &p, &c1, &c2, &other.pk));
    }
}
