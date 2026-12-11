//! Election context — the 96-byte block bound into every Fiat–Shamir challenge.
//!
//! `ctx = chainId (uint256 BE) ‖ electionAddress (32B: 12 zero bytes ‖ 20 address bytes) ‖ electionId (uint256 BE)`
//!
//! Binding this into every transcript makes any proof worthless outside the
//! exact chain + election contract + election id it was produced for
//! (docs/plan/04-cryptography.md §5).

use crate::curve::{u256_from_str, u256_from_u64};
use crate::error::CryptoError;

pub const CTX_BYTES: usize = 96;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ElectionContext {
    /// EVM chain id, as a big-endian uint256.
    pub chain_id: [u8; 32],
    /// The election contract address (20 bytes).
    pub election_address: [u8; 20],
    /// The election id assigned by the factory, as a big-endian uint256.
    pub election_id: [u8; 32],
}

impl ElectionContext {
    pub fn new(chain_id: u64, election_address: [u8; 20], election_id: u64) -> Self {
        Self {
            chain_id: u256_from_u64(chain_id),
            election_address,
            election_id: u256_from_u64(election_id),
        }
    }

    /// Build from string inputs (decimal or 0x-hex numbers, 0x address) —
    /// the CLI/WASM boundary form.
    pub fn from_strings(
        chain_id: &str,
        election_address: &str,
        election_id: &str,
    ) -> Result<Self, CryptoError> {
        Ok(Self {
            chain_id: u256_from_str(chain_id)?,
            election_address: parse_address(election_address)?,
            election_id: u256_from_str(election_id)?,
        })
    }

    /// The canonical 96-byte transcript block.
    pub fn to_bytes(&self) -> [u8; CTX_BYTES] {
        let mut out = [0u8; CTX_BYTES];
        out[..32].copy_from_slice(&self.chain_id);
        // address left-padded into a 32-byte word, as Solidity does.
        out[44..64].copy_from_slice(&self.election_address);
        out[64..].copy_from_slice(&self.election_id);
        out
    }

    pub fn address_hex(&self) -> String {
        format!("0x{}", hex::encode(self.election_address))
    }
}

/// Parse a 20-byte 0x address (case-insensitive; checksum not enforced here).
pub fn parse_address(s: &str) -> Result<[u8; 20], CryptoError> {
    let t = s.trim();
    let h = t
        .strip_prefix("0x")
        .or_else(|| t.strip_prefix("0X"))
        .unwrap_or(t);
    if h.len() != 40 {
        return Err(CryptoError::Malformed(format!(
            "address must be 20 bytes (40 hex chars): {s}"
        )));
    }
    let raw = hex::decode(h).map_err(|e| CryptoError::BadHex(format!("{s}: {e}")))?;
    let mut out = [0u8; 20];
    out.copy_from_slice(&raw);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ctx_layout() {
        let ctx = ElectionContext::new(31337, [0xAA; 20], 7);
        let b = ctx.to_bytes();
        assert_eq!(&b[24..32], &31337u64.to_be_bytes());
        assert_eq!(&b[32..44], &[0u8; 12]); // address padding
        assert_eq!(&b[44..64], &[0xAA; 20]);
        assert_eq!(b[95], 7);
    }

    #[test]
    fn from_strings_accepts_dec_and_hex() {
        let a = ElectionContext::from_strings(
            "31337",
            "0x00000000000000000000000000000000000000aa",
            "1",
        )
        .unwrap();
        let b = ElectionContext::from_strings(
            "0x7a69",
            "0x00000000000000000000000000000000000000AA",
            "0x1",
        )
        .unwrap();
        assert_eq!(a, b);
    }
}
