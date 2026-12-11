//! Error types.
//!
//! Two families:
//! - [`CryptoError`] — malformed *inputs* (bad encodings, out-of-range values).
//!   These are programming/integration errors and should surface loudly.
//! - [`VerifyFailure`] — well-formed inputs whose *proofs do not verify*.
//!   These are the interesting ones: they say exactly which check failed,
//!   which is what an auditor or a debugging integrator needs.

use thiserror::Error;

/// Malformed or out-of-range input.
#[derive(Debug, Error, PartialEq, Eq, Clone)]
pub enum CryptoError {
    #[error("invalid point encoding: {0}")]
    InvalidPoint(&'static str),

    #[error("non-canonical scalar encoding (value must be < r)")]
    NonCanonicalScalar,

    #[error("non-canonical base-field encoding (value must be < p)")]
    NonCanonicalField,

    #[error("wrong byte length: expected {expected}, got {got}")]
    WrongLength { expected: usize, got: usize },

    #[error("unsupported wire version {0} (this library speaks version 1)")]
    BadVersion(u8),

    #[error("candidate count {0} out of range [2, 32]")]
    CandidateCountOutOfRange(usize),

    #[error("choice {choice} out of range for {candidates} candidates")]
    ChoiceOutOfRange { choice: usize, candidates: usize },

    #[error("malformed hex string: {0}")]
    BadHex(String),

    #[error("malformed input: {0}")]
    Malformed(String),

    #[error("uint256 value out of range: {0}")]
    UintOutOfRange(String),

    #[error("count not recovered within max_count = {0} (aggregate does not decrypt to a count in range)")]
    CountNotFound(u64),
}

/// A cryptographic check that failed. Every variant names *where*.
#[derive(Debug, Error, PartialEq, Eq, Clone)]
pub enum VerifyFailure {
    #[error("ballot has {got} slots, expected {expected}")]
    SlotCount { expected: usize, got: usize },

    #[error("ballot proof-array lengths do not match slot count")]
    ProofCount,

    #[error("0/1 OR-proof invalid at slot {0}")]
    OrProof(usize),

    #[error("sum-to-1 proof invalid")]
    SumProof,

    #[error("decryption proof invalid for candidate {0}")]
    DecryptionProof(usize),

    #[error("claimed count is not the decryption for candidate {0}")]
    WrongCount(usize),

    #[error("aggregate mismatch at candidate {0} (recomputed fold differs from the claimed/on-chain aggregate)")]
    AggregateMismatch(usize),

    #[error("tally result arrays have wrong length")]
    TallyShape,

    #[error("ballot {ballot} failed verification: {source}")]
    Ballot {
        ballot: usize,
        #[source]
        source: Box<VerifyFailure>,
    },

    #[error("schnorr proof-of-possession invalid")]
    Schnorr,
}
