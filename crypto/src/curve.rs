//! BN254 (alt_bn128) point and scalar encodings — the primitive layer every
//! wire format builds on.
//!
//! Normative rules (docs/plan/04-cryptography.md §6.1):
//! - A G1 point is **64 bytes**: `x ‖ y`, each a 32-byte big-endian base-field
//!   element, uncompressed affine — exactly the layout Ethereum's `ecAdd`/`ecMul`
//!   precompiles consume. The **point at infinity encodes as 64 zero bytes**
//!   (the precompile convention).
//! - A scalar is **32 bytes big-endian** and MUST be canonical (`< r`);
//!   decoders reject non-canonical values (prevents proof malleability via
//!   duplicate encodings of one scalar).
//! - Decoders MUST validate points are on the curve. BN254 G1 has **cofactor 1**,
//!   so on-curve membership is full group membership — no subgroup check needed.

use ark_bn254::{Fq, Fr, G1Affine, G1Projective};
use ark_ec::{AffineRepr, CurveGroup};
use ark_ff::{BigInteger, PrimeField};

use crate::error::CryptoError;

/// The working group: BN254 G1, projective coordinates, additive notation.
pub type G = G1Projective;
/// The scalar field F_r.
pub type Scalar = Fr;

pub const POINT_BYTES: usize = 64;
pub const SCALAR_BYTES: usize = 32;

// ---------------------------------------------------------------------------
// Field-element helpers (canonical big-endian)
// ---------------------------------------------------------------------------

fn fq_to_be(x: &Fq) -> [u8; 32] {
    let mut out = [0u8; 32];
    out.copy_from_slice(&x.into_bigint().to_bytes_be());
    out
}

fn fr_to_be(x: &Fr) -> [u8; 32] {
    let mut out = [0u8; 32];
    out.copy_from_slice(&x.into_bigint().to_bytes_be());
    out
}

/// Parse a base-field element, rejecting non-canonical encodings (>= p).
fn canonical_fq(b: &[u8; 32]) -> Result<Fq, CryptoError> {
    let x = Fq::from_be_bytes_mod_order(b);
    if fq_to_be(&x) != *b {
        return Err(CryptoError::NonCanonicalField);
    }
    Ok(x)
}

/// Parse a scalar, rejecting non-canonical encodings (>= r).
pub fn scalar_from_bytes(b: &[u8]) -> Result<Fr, CryptoError> {
    let b: &[u8; 32] = b.try_into().map_err(|_| CryptoError::WrongLength {
        expected: SCALAR_BYTES,
        got: b.len(),
    })?;
    let x = Fr::from_be_bytes_mod_order(b);
    if fr_to_be(&x) != *b {
        return Err(CryptoError::NonCanonicalScalar);
    }
    Ok(x)
}

pub fn scalar_to_bytes(s: &Fr) -> [u8; SCALAR_BYTES] {
    fr_to_be(s)
}

// ---------------------------------------------------------------------------
// Point encoding
// ---------------------------------------------------------------------------

/// `x ‖ y` big-endian, 64 bytes; infinity = all zeros.
pub fn point_to_bytes(p: &G) -> [u8; POINT_BYTES] {
    let aff = p.into_affine();
    match aff.xy() {
        None => [0u8; POINT_BYTES],
        Some((x, y)) => {
            let mut out = [0u8; POINT_BYTES];
            out[..32].copy_from_slice(&fq_to_be(x));
            out[32..].copy_from_slice(&fq_to_be(y));
            out
        }
    }
}

/// Validating decode: canonical coordinates, on-curve (or the all-zero infinity).
pub fn point_from_bytes(b: &[u8]) -> Result<G, CryptoError> {
    if b.len() != POINT_BYTES {
        return Err(CryptoError::WrongLength {
            expected: POINT_BYTES,
            got: b.len(),
        });
    }
    if b.iter().all(|&x| x == 0) {
        return Ok(G::default()); // point at infinity
    }
    let x = canonical_fq(b[..32].try_into().unwrap())?;
    let y = canonical_fq(b[32..].try_into().unwrap())?;
    let aff = G1Affine::new_unchecked(x, y);
    if !aff.is_on_curve() {
        return Err(CryptoError::InvalidPoint("coordinates not on the curve"));
    }
    // BN254 G1 cofactor is 1: on-curve ⇒ in the prime-order group. No subgroup check.
    Ok(aff.into())
}

/// The two 32-byte coordinate halves (x, y); infinity → (0, 0).
pub fn point_coords(p: &G) -> ([u8; 32], [u8; 32]) {
    let b = point_to_bytes(p);
    let mut x = [0u8; 32];
    let mut y = [0u8; 32];
    x.copy_from_slice(&b[..32]);
    y.copy_from_slice(&b[32..]);
    (x, y)
}

pub fn point_from_coords(x: &[u8; 32], y: &[u8; 32]) -> Result<G, CryptoError> {
    let mut b = [0u8; POINT_BYTES];
    b[..32].copy_from_slice(x);
    b[32..].copy_from_slice(y);
    point_from_bytes(&b)
}

// ---------------------------------------------------------------------------
// Hex helpers (0x-prefixed, case-insensitive on input, lowercase on output)
// ---------------------------------------------------------------------------

fn strip_0x(s: &str) -> &str {
    let s = s.trim();
    s.strip_prefix("0x")
        .or_else(|| s.strip_prefix("0X"))
        .unwrap_or(s)
}

/// Decode hex into exactly `N` bytes, left-padding short values with zeros
/// (so `"0x1"` is a valid uint256). Odd-length hex is zero-extended on the left.
pub fn hex_to_fixed<const N: usize>(s: &str) -> Result<[u8; N], CryptoError> {
    let h = strip_0x(s);
    if h.is_empty() {
        return Err(CryptoError::BadHex("empty hex string".into()));
    }
    let padded = if h.len() % 2 == 1 {
        format!("0{h}")
    } else {
        h.to_string()
    };
    let raw = hex::decode(&padded).map_err(|e| CryptoError::BadHex(format!("{s}: {e}")))?;
    if raw.len() > N {
        return Err(CryptoError::WrongLength {
            expected: N,
            got: raw.len(),
        });
    }
    let mut out = [0u8; N];
    out[N - raw.len()..].copy_from_slice(&raw);
    Ok(out)
}

pub fn hex32(b: &[u8; 32]) -> String {
    format!("0x{}", hex::encode(b))
}

pub fn bytes_to_hex(b: &[u8]) -> String {
    format!("0x{}", hex::encode(b))
}

pub fn hex_to_bytes(s: &str) -> Result<Vec<u8>, CryptoError> {
    let h = strip_0x(s);
    hex::decode(h).map_err(|e| CryptoError::BadHex(format!("{s}: {e}")))
}

pub fn scalar_to_hex(s: &Fr) -> String {
    hex32(&scalar_to_bytes(s))
}

pub fn scalar_from_hex(s: &str) -> Result<Fr, CryptoError> {
    scalar_from_bytes(&hex_to_fixed::<32>(s)?)
}

/// Point as `(x_hex, y_hex)` — the JSON/ABI-facing representation.
pub fn point_to_hex_xy(p: &G) -> (String, String) {
    let (x, y) = point_coords(p);
    (hex32(&x), hex32(&y))
}

pub fn point_from_hex_xy(x: &str, y: &str) -> Result<G, CryptoError> {
    point_from_coords(&hex_to_fixed::<32>(x)?, &hex_to_fixed::<32>(y)?)
}

/// Public key as a single 128-hex-char string (`0x` + x ‖ y).
pub fn point_to_hex(p: &G) -> String {
    bytes_to_hex(&point_to_bytes(p))
}

pub fn point_from_hex(s: &str) -> Result<G, CryptoError> {
    point_from_bytes(&hex_to_fixed::<64>(s)?)
}

// ---------------------------------------------------------------------------
// uint256 helpers (decimal or hex input — CLI/WASM boundary friendliness)
// ---------------------------------------------------------------------------

/// Parse `"123"`, `"0xabc"`, into a 32-byte big-endian uint256.
pub fn u256_from_str(s: &str) -> Result<[u8; 32], CryptoError> {
    let t = s.trim();
    if t.starts_with("0x") || t.starts_with("0X") {
        return hex_to_fixed::<32>(t);
    }
    if t.is_empty() || !t.bytes().all(|b| b.is_ascii_digit()) {
        return Err(CryptoError::Malformed(format!(
            "not a decimal or 0x-hex uint256: {s}"
        )));
    }
    // Schoolbook decimal → 256-bit big-endian: out = out*10 + digit.
    let mut out = [0u8; 32];
    for d in t.bytes() {
        let mut carry = (d - b'0') as u32;
        for byte in out.iter_mut().rev() {
            let v = (*byte as u32) * 10 + carry;
            *byte = (v & 0xff) as u8;
            carry = v >> 8;
        }
        if carry != 0 {
            return Err(CryptoError::UintOutOfRange(s.into()));
        }
    }
    Ok(out)
}

/// Format a 32-byte big-endian uint256 as decimal (for cross-checks & display).
pub fn u256_to_dec(b: &[u8; 32]) -> String {
    let mut digits = vec![0u8]; // little-endian decimal digits
    for &byte in b {
        // digits = digits*256 + byte
        let mut carry = byte as u32;
        for d in digits.iter_mut() {
            let v = (*d as u32) * 256 + carry;
            *d = (v % 10) as u8;
            carry = v / 10;
        }
        while carry > 0 {
            digits.push((carry % 10) as u8);
            carry /= 10;
        }
    }
    while digits.len() > 1 && *digits.last().unwrap() == 0 {
        digits.pop();
    }
    digits.iter().rev().map(|d| (b'0' + d) as char).collect()
}

pub fn u256_from_u64(v: u64) -> [u8; 32] {
    let mut out = [0u8; 32];
    out[24..].copy_from_slice(&v.to_be_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use ark_ec::Group;
    use ark_ff::UniformRand;
    use ark_std::Zero;

    #[test]
    fn point_round_trip_including_infinity() {
        let mut rng = rand::thread_rng();
        let g = G::generator();
        let p = g * Fr::rand(&mut rng);
        assert_eq!(point_from_bytes(&point_to_bytes(&p)).unwrap(), p);
        let inf = G::zero();
        let b = point_to_bytes(&inf);
        assert_eq!(b, [0u8; 64]);
        assert!(point_from_bytes(&b).unwrap().is_zero());
    }

    #[test]
    fn generator_encodes_as_1_2() {
        let b = point_to_bytes(&G::generator());
        let mut expect = [0u8; 64];
        expect[31] = 1;
        expect[63] = 2;
        assert_eq!(b, expect);
    }

    #[test]
    fn off_curve_point_rejected() {
        let mut b = point_to_bytes(&G::generator());
        b[63] = 3; // y = 3: 9 != 1 + 3
        assert!(matches!(
            point_from_bytes(&b),
            Err(CryptoError::InvalidPoint(_))
        ));
    }

    #[test]
    fn non_canonical_coordinate_rejected() {
        // x = p (the field modulus) is a non-canonical encoding of 0.
        let p_bytes = hex_to_fixed::<32>(
            "0x30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47",
        )
        .unwrap();
        let mut b = [0u8; 64];
        b[..32].copy_from_slice(&p_bytes);
        b[63] = 2;
        assert!(point_from_bytes(&b).is_err());
    }

    #[test]
    fn scalar_canonicality_enforced() {
        // r itself is a non-canonical encoding of 0.
        let r_bytes = hex_to_fixed::<32>(
            "0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001",
        )
        .unwrap();
        assert_eq!(
            scalar_from_bytes(&r_bytes),
            Err(CryptoError::NonCanonicalScalar)
        );
        // r - 1 is canonical.
        let mut rm1 = r_bytes;
        rm1[31] = 0;
        assert!(scalar_from_bytes(&rm1).is_ok());
    }

    #[test]
    fn u256_decimal_round_trip() {
        for s in [
            "0",
            "1",
            "255",
            "256",
            "18446744073709551616",
            "213972610649617067069373399888743684462731413117625651409595080255781235253",
        ] {
            let b = u256_from_str(s).unwrap();
            assert_eq!(u256_to_dec(&b), s);
        }
        assert_eq!(u256_from_str("0x01").unwrap(), u256_from_u64(1));
    }
}
