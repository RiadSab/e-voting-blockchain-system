//! # evote-crypto
//!
//! Election cryptography for the e-voting platform: exponential ElGamal over
//! BN254, sigma proofs (0/1 OR-proofs, sum-to-1, decryption correctness),
//! homomorphic tally, and the frozen wire formats shared with the Solidity
//! verifier and the TypeScript services.
//!
//! **Stateless by design**: inputs are bytes/values, outputs are bytes/values.
//! No storage, no network, no chain access — those live in the services
//! around this crate.
//!
//! Normative specification: `docs/plan/04-cryptography.md` in the repository.
//! Protocol identity: [`SPEC_ID`], wire format [`wire::WIRE_VERSION`].
//!
//! ## Layer map
//!
//! | Module | Contents |
//! |---|---|
//! | [`curve`] | BN254 point/scalar encodings (precompile layout), hex, uint256 helpers |
//! | [`ctx`] | [`ElectionContext`] — the 96-byte block bound into every challenge |
//! | [`transcript`] | Domain tags + hardened Fiat–Shamir transcript builder |
//! | [`elgamal`] | Keygen, exponential encryption, homomorphic ops, BSGS count recovery |
//! | [`sigma`] | Chaum–Pedersen core + the 0/1 OR-proof |
//! | [`ballot`] | One-hot ballots: build + verify (OR-proofs ∧ sum-to-1) |
//! | [`tally`] | Fold, provable decryption, tally + full-election verification |
//! | [`digest`] | The Semaphore-message ballot digest (`abi.encode` + keccak ≫ 8) |
//! | [`wire`] | Frozen binary format v1 |
//! | [`json`] | JSON forms (REST boundary, CLI files, audit bundles) |
//! | [`abi`] | Contract-call view (uint256 arrays/structs) |
//! | [`schnorr`] | Key proof-of-possession for the ceremony |
//! | [`wasm`] *(feature `wasm`)* | Browser bindings |
//!
//! ## Quick start (native)
//!
//! ```rust
//! use evote_crypto::{ballot, ctx::ElectionContext, elgamal, tally};
//!
//! let mut rng = rand::thread_rng();
//! let ctx = ElectionContext::new(31337, [0u8; 20], 1);
//! let keys = elgamal::keygen(&mut rng);                 // ceremony (offline!)
//!
//! // Voters:
//! let b0 = ballot::build_ballot(&ctx, 1, 3, &keys.pk, &mut rng).unwrap();
//! let b1 = ballot::build_ballot(&ctx, 1, 3, &keys.pk, &mut rng).unwrap();
//! ballot::verify_ballot(&ctx, 3, &b0, &keys.pk).unwrap();
//!
//! // Tally:
//! let agg = tally::fold_ballots(&[b0.clone(), b1.clone()], 3).unwrap();
//! let result = tally::tally(&ctx, &keys.sk, &agg, 2, &mut rng).unwrap();
//! assert_eq!(result.counts, vec![0, 2, 0]);
//!
//! // Anyone:
//! tally::verify_election(&ctx, &keys.pk, 3, &[b0, b1], Some(&agg), &result).unwrap();
//! ```

pub mod abi;
pub mod ballot;
pub mod ctx;
pub mod curve;
pub mod digest;
pub mod elgamal;
pub mod error;
pub mod json;
pub mod schnorr;
pub mod sigma;
pub mod tally;
pub mod transcript;
pub mod vectors_format;
pub mod wire;

#[cfg(feature = "wasm")]
pub mod wasm;

/// Protocol identity string; changes only with a breaking protocol revision.
pub const SPEC_ID: &str = "EVOTE/BN254/v1";

pub use ballot::{build_ballot, verify_ballot, Ballot, MAX_CANDIDATES, MIN_CANDIDATES};
pub use ctx::ElectionContext;
pub use curve::{Scalar, G};
pub use elgamal::{keygen, Ciphertext, Keypair};
pub use error::{CryptoError, VerifyFailure};
pub use sigma::{CpProof, OrBranch, OrProof};
pub use tally::{fold_ballots, tally, verify_election, verify_tally, TallyResult};
pub use wire::WIRE_VERSION;
