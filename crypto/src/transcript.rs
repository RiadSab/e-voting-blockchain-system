//! Hardened Fiat–Shamir transcripts (docs/plan/04-cryptography.md §5).
//!
//! Every challenge binds, in order: a 32-byte **domain tag** (keccak256 of an
//! ASCII protocol label), the 96-byte **election context**, any **statement
//! position** (slot / candidate index as uint256), the statement's **public
//! points**, and **all commitments** — then reduces keccak256 of the whole
//! transcript modulo the scalar order `r`.
//!
//! The Solidity verifier must reproduce these bytes exactly; the domain-tag
//! constants below are the cross-stack anchors.

use ark_bn254::Fr;
use ark_ff::PrimeField;
use sha3::{Digest, Keccak256};

use crate::ctx::ElectionContext;
use crate::curve::{point_to_bytes, G};

/// Domain labels. The 32-byte tag entering the transcript is `keccak256(label)`.
pub const DOMAIN_OR: &str = "EVOTE/BN254/OR/v1";
pub const DOMAIN_SUM: &str = "EVOTE/BN254/SUM/v1";
pub const DOMAIN_DEC: &str = "EVOTE/BN254/DEC/v1";
pub const DOMAIN_POP: &str = "EVOTE/BN254/POP/v1";

pub fn keccak256(data: &[u8]) -> [u8; 32] {
    let mut h = Keccak256::new();
    h.update(data);
    h.finalize().into()
}

/// `keccak256(label)` — the 32-byte tag a Solidity verifier declares as a constant.
pub fn domain_tag(label: &str) -> [u8; 32] {
    keccak256(label.as_bytes())
}

/// Incremental transcript builder.
pub struct Transcript(Keccak256);

impl Transcript {
    /// Start a context-bound transcript: absorbs `tag ‖ ctx`.
    pub fn new(domain: &str, ctx: &ElectionContext) -> Self {
        let mut h = Keccak256::new();
        h.update(domain_tag(domain));
        h.update(ctx.to_bytes());
        Self(h)
    }

    /// Start a transcript bound only to the domain tag (used by the key
    /// proof-of-possession, which exists before any election does).
    pub fn new_unbound(domain: &str) -> Self {
        let mut h = Keccak256::new();
        h.update(domain_tag(domain));
        Self(h)
    }

    /// Absorb an index (slot / candidate) as a 32-byte big-endian uint256.
    pub fn index(mut self, i: u64) -> Self {
        let mut b = [0u8; 32];
        b[24..].copy_from_slice(&i.to_be_bytes());
        self.0.update(b);
        self
    }

    /// Absorb a curve point (64-byte precompile layout).
    pub fn point(mut self, p: &G) -> Self {
        self.0.update(point_to_bytes(p));
        self
    }

    /// Finish: challenge = keccak256(transcript) mod r.
    pub fn challenge(self) -> Fr {
        let digest: [u8; 32] = self.0.finalize().into();
        Fr::from_be_bytes_mod_order(&digest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ark_ec::Group;

    #[test]
    fn different_domains_give_different_challenges() {
        let ctx = ElectionContext::new(1, [0; 20], 1);
        let g = G::generator();
        let a = Transcript::new(DOMAIN_OR, &ctx).point(&g).challenge();
        let b = Transcript::new(DOMAIN_SUM, &ctx).point(&g).challenge();
        assert_ne!(a, b);
    }

    #[test]
    fn context_and_index_bind() {
        let g = G::generator();
        let c1 = ElectionContext::new(1, [0; 20], 1);
        let c2 = ElectionContext::new(2, [0; 20], 1);
        assert_ne!(
            Transcript::new(DOMAIN_OR, &c1).point(&g).challenge(),
            Transcript::new(DOMAIN_OR, &c2).point(&g).challenge()
        );
        assert_ne!(
            Transcript::new(DOMAIN_OR, &c1)
                .index(0)
                .point(&g)
                .challenge(),
            Transcript::new(DOMAIN_OR, &c1)
                .index(1)
                .point(&g)
                .challenge()
        );
    }
}
