//! Exponential ElGamal over BN254 G1 (additive notation).
//!
//! - KeyGen: `sk ←$ F_r`, `pk = g·sk`
//! - Encrypt(m; β): `(c1, c2) = (g·β, g·m + pk·β)` — the message rides in the
//!   exponent, which is what makes ciphertexts *additively homomorphic*:
//!   componentwise point addition adds the underlying messages.
//! - Decrypt: `g·m = c2 − sk·c1`, then recover the integer `m` by a bounded
//!   discrete-log search (baby-step giant-step, O(√max)).
//!
//! Per-candidate election tallying = homomorphically summing every ballot's
//! slot `i`, decrypting once, and recovering a count bounded by the number of
//! registered voters.

use ark_ec::Group;
use ark_ff::UniformRand;
use ark_std::Zero;
use rand::{CryptoRng, RngCore};
use std::collections::HashMap;

use crate::curve::{point_to_bytes, Scalar, G};

#[derive(Clone, Debug)]
pub struct Keypair {
    pub sk: Scalar,
    pub pk: G,
}

pub fn keygen<R: RngCore + CryptoRng>(rng: &mut R) -> Keypair {
    let sk = Scalar::rand(rng);
    let pk = G::generator() * sk;
    Keypair { sk, pk }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ciphertext {
    pub c1: G,
    pub c2: G,
}

impl Ciphertext {
    /// The additive identity: an encryption of 0 with β = 0. Starting
    /// accumulator for any homomorphic fold.
    pub fn zero() -> Self {
        Self {
            c1: G::zero(),
            c2: G::zero(),
        }
    }

    pub fn add(&self, other: &Self) -> Self {
        Self {
            c1: self.c1 + other.c1,
            c2: self.c2 + other.c2,
        }
    }

    pub fn sub(&self, other: &Self) -> Self {
        Self {
            c1: self.c1 - other.c1,
            c2: self.c2 - other.c2,
        }
    }
}

/// Encrypt with caller-supplied randomness (the ballot builder needs β for its proofs).
pub fn encrypt_with_randomness(m: u64, beta: &Scalar, pk: &G) -> Ciphertext {
    let g = G::generator();
    Ciphertext {
        c1: g * beta,
        c2: g * Scalar::from(m) + *pk * beta,
    }
}

/// Encrypt with fresh randomness; returns (ciphertext, β).
pub fn encrypt<R: RngCore + CryptoRng>(m: u64, pk: &G, rng: &mut R) -> (Ciphertext, Scalar) {
    let beta = Scalar::rand(rng);
    (encrypt_with_randomness(m, &beta, pk), beta)
}

/// The decryption share `S = sk·c1` (published at tally time, with a proof).
pub fn decryption_share(c1: &G, sk: &Scalar) -> G {
    *c1 * sk
}

/// Decrypt to the group element `g·m = c2 − sk·c1`.
pub fn decrypt_point(ct: &Ciphertext, sk: &Scalar) -> G {
    ct.c2 - decryption_share(&ct.c1, sk)
}

/// Reference discrete log: linear scan. O(max). Kept as the test oracle for BSGS.
pub fn linear_dlog(target: &G, max: u64) -> Option<u64> {
    let g = G::generator();
    let mut acc = G::zero();
    for n in 0..=max {
        if acc == *target {
            return Some(n);
        }
        acc += g;
    }
    None
}

/// Baby-step giant-step discrete log over `[0, max]`. O(√max) time and memory.
///
/// Writes `n = i·s + j` with `0 <= j < s`: precompute the baby table
/// `{ j·g → j }`, then walk `target − i·(s·g)` looking it up.
pub fn bsgs_dlog(target: &G, max: u64) -> Option<u64> {
    if target.is_zero() {
        return Some(0);
    }
    let s = ((max as f64).sqrt().floor() as u64) + 1;
    let g = G::generator();

    let mut table: HashMap<[u8; 64], u64> = HashMap::with_capacity(s as usize);
    let mut acc = G::zero();
    for j in 0..s {
        table.entry(point_to_bytes(&acc)).or_insert(j);
        acc += g;
    }

    let giant = g * Scalar::from(s);
    let mut gamma = *target;
    let mut i = 0u64;
    while i.saturating_mul(s) <= max {
        if let Some(&j) = table.get(&point_to_bytes(&gamma)) {
            let n = i * s + j;
            // The discrete log is unique mod r (astronomically large), so a hit
            // above `max` means the true value is out of range.
            return if n <= max { Some(n) } else { None };
        }
        gamma -= giant;
        i += 1;
    }
    None
}

/// Decrypt and recover the integer count in `[0, max]`.
pub fn decrypt_count(ct: &Ciphertext, sk: &Scalar, max: u64) -> Option<u64> {
    bsgs_dlog(&decrypt_point(ct, sk), max)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::thread_rng;

    #[test]
    fn round_trip() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        for m in [0u64, 1, 7, 100] {
            let (ct, _) = encrypt(m, &kp.pk, &mut rng);
            assert_eq!(decrypt_count(&ct, &kp.sk, 100), Some(m));
        }
    }

    #[test]
    fn homomorphic_per_candidate_tally() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        // 3 candidates [A,B,C]; voters pick B, B, A -> expect [1,2,0].
        let ballots = [[0u64, 1, 0], [0, 1, 0], [1, 0, 0]];
        let n = 3;
        let mut totals = vec![Ciphertext::zero(); n];
        for b in ballots {
            for (c, &m) in b.iter().enumerate() {
                let (ct, _) = encrypt(m, &kp.pk, &mut rng);
                totals[c] = totals[c].add(&ct);
            }
        }
        let counts: Vec<u64> = (0..n)
            .map(|c| decrypt_count(&totals[c], &kp.sk, 100).unwrap())
            .collect();
        assert_eq!(counts, vec![1, 2, 0]);
    }

    #[test]
    fn bsgs_matches_linear_scan() {
        let g = G::generator();
        for max in [0u64, 1, 2, 3, 10, 101] {
            for n in 0..=max {
                let t = g * Scalar::from(n);
                assert_eq!(bsgs_dlog(&t, max), Some(n), "n={n} max={max}");
                assert_eq!(bsgs_dlog(&t, max), linear_dlog(&t, max));
            }
        }
    }

    #[test]
    fn bsgs_out_of_range_is_none() {
        let g = G::generator();
        assert_eq!(bsgs_dlog(&(g * Scalar::from(50u64)), 49), None);
        assert_eq!(bsgs_dlog(&(g * Scalar::from(1u64)), 0), None);
    }
}
