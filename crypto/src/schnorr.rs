//! Schnorr proof of possession (PoP) of an ElGamal secret key.
//!
//! Optional but recommended at the key ceremony: publishing `pk` together with
//! a PoP proves the authority actually holds `sk` (rules out rogue/related-key
//! games before any ballot is cast). Not bound to an election context — keys
//! exist before elections do — only to its domain tag.
//!
//! Statement: knowledge of `sk` with `pk = g·sk`.
//! Challenge: `c = keccak256( TAG_POP ‖ g ‖ pk ‖ t ) mod r`.

use ark_ec::Group;
use ark_ff::UniformRand;
use rand::{CryptoRng, RngCore};

use crate::curve::{Scalar, G};
use crate::transcript::{Transcript, DOMAIN_POP};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SchnorrProof {
    pub t: G,
    pub c: Scalar,
    pub z: Scalar,
}

fn challenge(pk: &G, t: &G) -> Scalar {
    Transcript::new_unbound(DOMAIN_POP)
        .point(&G::generator())
        .point(pk)
        .point(t)
        .challenge()
}

pub fn prove_possession<R: RngCore + CryptoRng>(sk: &Scalar, pk: &G, rng: &mut R) -> SchnorrProof {
    let r = Scalar::rand(rng);
    let t = G::generator() * r;
    let c = challenge(pk, &t);
    let z = r + c * sk;
    SchnorrProof { t, c, z }
}

pub fn verify_possession(pk: &G, proof: &SchnorrProof) -> bool {
    let c = challenge(pk, &proof.t);
    if c != proof.c {
        return false;
    }
    G::generator() * proof.z == proof.t + *pk * c
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::elgamal::keygen;
    use rand::thread_rng;

    #[test]
    fn pop_round_trip() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let proof = prove_possession(&kp.sk, &kp.pk, &mut rng);
        assert!(verify_possession(&kp.pk, &proof));
    }

    #[test]
    fn pop_wrong_key_fails() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let other = keygen(&mut rng);
        let proof = prove_possession(&other.sk, &other.pk, &mut rng);
        assert!(!verify_possession(&kp.pk, &proof));
    }
}
