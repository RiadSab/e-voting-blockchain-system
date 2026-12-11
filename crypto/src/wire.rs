//! The frozen binary wire format, version 1 (docs/plan/04-cryptography.md §6.2).
//!
//! ```text
//! offset  size    field
//! 0       1       version = 0x01
//! 1       2       n = candidatesCount (u16 BE)
//! 3       n·128   slots:      per slot  c1(64) ‖ c2(64)
//! …       n·384   or_proofs:  per slot  branch0 ‖ branch1, each = a1(64) ‖ a2(64) ‖ c(32) ‖ z(32)
//! …       192     sum_proof:  a1(64) ‖ a2(64) ‖ c(32) ‖ z(32)
//! ```
//! Total = `3 + 704·n` bytes. Decoding validates everything: version, bounds,
//! exact length, on-curve points, canonical scalars.

use crate::ballot::{Ballot, MAX_CANDIDATES, MIN_CANDIDATES};
use crate::curve::{
    point_from_bytes, point_to_bytes, scalar_from_bytes, scalar_to_bytes, POINT_BYTES, SCALAR_BYTES,
};
use crate::elgamal::Ciphertext;
use crate::error::CryptoError;
use crate::sigma::{CpProof, OrBranch, OrProof};

/// Wire/protocol version. Bumping it is a protocol change (frozen-spec rule).
pub const WIRE_VERSION: u8 = 1;

const BRANCH_BYTES: usize = 2 * POINT_BYTES + 2 * SCALAR_BYTES; // 192
const SLOT_BYTES: usize = 2 * POINT_BYTES; // 128
const OR_BYTES: usize = 2 * BRANCH_BYTES; // 384

pub fn ballot_wire_size(n: usize) -> usize {
    3 + n * (SLOT_BYTES + OR_BYTES) + BRANCH_BYTES
}

fn push_branch(
    out: &mut Vec<u8>,
    a1: &crate::curve::G,
    a2: &crate::curve::G,
    c: &crate::curve::Scalar,
    z: &crate::curve::Scalar,
) {
    out.extend_from_slice(&point_to_bytes(a1));
    out.extend_from_slice(&point_to_bytes(a2));
    out.extend_from_slice(&scalar_to_bytes(c));
    out.extend_from_slice(&scalar_to_bytes(z));
}

pub fn ballot_to_bytes(b: &Ballot) -> Vec<u8> {
    let n = b.slots.len();
    let mut out = Vec::with_capacity(ballot_wire_size(n));
    out.push(WIRE_VERSION);
    out.extend_from_slice(&(n as u16).to_be_bytes());
    for ct in &b.slots {
        out.extend_from_slice(&point_to_bytes(&ct.c1));
        out.extend_from_slice(&point_to_bytes(&ct.c2));
    }
    for p in &b.or_proofs {
        push_branch(&mut out, &p.b0.a1, &p.b0.a2, &p.b0.c, &p.b0.z);
        push_branch(&mut out, &p.b1.a1, &p.b1.a2, &p.b1.c, &p.b1.z);
    }
    push_branch(
        &mut out,
        &b.sum_proof.a1,
        &b.sum_proof.a2,
        &b.sum_proof.c,
        &b.sum_proof.z,
    );
    out
}

struct Reader<'a> {
    buf: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], CryptoError> {
        if self.pos + n > self.buf.len() {
            return Err(CryptoError::WrongLength {
                expected: self.pos + n,
                got: self.buf.len(),
            });
        }
        let s = &self.buf[self.pos..self.pos + n];
        self.pos += n;
        Ok(s)
    }

    fn point(&mut self) -> Result<crate::curve::G, CryptoError> {
        point_from_bytes(self.take(POINT_BYTES)?)
    }

    fn scalar(&mut self) -> Result<crate::curve::Scalar, CryptoError> {
        scalar_from_bytes(self.take(SCALAR_BYTES)?)
    }

    fn branch(&mut self) -> Result<OrBranch, CryptoError> {
        Ok(OrBranch {
            a1: self.point()?,
            a2: self.point()?,
            c: self.scalar()?,
            z: self.scalar()?,
        })
    }
}

pub fn ballot_from_bytes(bytes: &[u8]) -> Result<Ballot, CryptoError> {
    let mut r = Reader { buf: bytes, pos: 0 };

    let version = r.take(1)?[0];
    if version != WIRE_VERSION {
        return Err(CryptoError::BadVersion(version));
    }
    let n = u16::from_be_bytes(r.take(2)?.try_into().unwrap()) as usize;
    if !(MIN_CANDIDATES..=MAX_CANDIDATES).contains(&n) {
        return Err(CryptoError::CandidateCountOutOfRange(n));
    }
    if bytes.len() != ballot_wire_size(n) {
        return Err(CryptoError::WrongLength {
            expected: ballot_wire_size(n),
            got: bytes.len(),
        });
    }

    let mut slots = Vec::with_capacity(n);
    for _ in 0..n {
        slots.push(Ciphertext {
            c1: r.point()?,
            c2: r.point()?,
        });
    }
    let mut or_proofs = Vec::with_capacity(n);
    for _ in 0..n {
        or_proofs.push(OrProof {
            b0: r.branch()?,
            b1: r.branch()?,
        });
    }
    let s = r.branch()?;
    let sum_proof = CpProof {
        a1: s.a1,
        a2: s.a2,
        c: s.c,
        z: s.z,
    };

    Ok(Ballot {
        slots,
        or_proofs,
        sum_proof,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ballot::{build_ballot, verify_ballot};
    use crate::ctx::ElectionContext;
    use crate::elgamal::keygen;
    use rand::thread_rng;

    #[test]
    fn round_trip() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let ctx = ElectionContext::new(1, [2; 20], 3);
        let b = build_ballot(&ctx, 2, 4, &kp.pk, &mut rng).unwrap();
        let bytes = ballot_to_bytes(&b);
        assert_eq!(bytes.len(), ballot_wire_size(4));
        let back = ballot_from_bytes(&bytes).unwrap();
        assert_eq!(back, b);
        verify_ballot(&ctx, 4, &back, &kp.pk).unwrap();
    }

    #[test]
    fn malformed_encodings_rejected() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let ctx = ElectionContext::new(1, [2; 20], 3);
        let b = build_ballot(&ctx, 0, 2, &kp.pk, &mut rng).unwrap();
        let bytes = ballot_to_bytes(&b);

        // Bad version.
        let mut t = bytes.clone();
        t[0] = 2;
        assert!(matches!(
            ballot_from_bytes(&t),
            Err(CryptoError::BadVersion(2))
        ));

        // Truncated.
        assert!(ballot_from_bytes(&bytes[..bytes.len() - 1]).is_err());

        // Trailing garbage.
        let mut t = bytes.clone();
        t.push(0);
        assert!(ballot_from_bytes(&t).is_err());

        // n out of range.
        let mut t = bytes.clone();
        t[2] = 1;
        assert!(matches!(
            ballot_from_bytes(&t),
            Err(CryptoError::CandidateCountOutOfRange(1))
        ));

        // Corrupt a point coordinate → off-curve.
        let mut t = bytes.clone();
        t[3 + 31] ^= 0x01;
        assert!(ballot_from_bytes(&t).is_err());
    }

    #[test]
    fn zero_ciphertext_round_trips() {
        // A ballot-shaped structure containing the identity point must survive
        // the infinity ↔ (0,0) mapping. (Not a valid ballot — encoding only.)
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let ctx = ElectionContext::new(1, [2; 20], 3);
        let mut b = build_ballot(&ctx, 0, 2, &kp.pk, &mut rng).unwrap();
        b.slots[1] = Ciphertext::zero();
        let back = ballot_from_bytes(&ballot_to_bytes(&b)).unwrap();
        assert_eq!(back, b);
    }
}
