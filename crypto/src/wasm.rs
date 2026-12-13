//! Browser bindings (feature `wasm`).
//!
//! Cross-boundary data is **strings only** — JSON in, JSON/hex out — never
//! rich types (docs/plan/04-cryptography.md §7). Randomness comes from the
//! browser CSPRNG via `getrandom`'s `js` backend (declared for wasm32 in
//! `Cargo.toml`).
//!
//! Build: `wasm-pack build --target web --features wasm`
//!
//! The context JSON is:
//! ```json
//! { "chainId": 11155111, "electionAddress": "0x…40 hex…",
//!   "electionId": "1", "numCandidates": 3 }
//! ```
//! (`chainId` / `electionId` accept a number or a string, decimal or 0x-hex.)

use wasm_bindgen::prelude::*;

use crate::abi::ballot_to_abi_json;
use crate::ballot::{build_ballot, verify_ballot as verify_ballot_core};
use crate::ctx::ElectionContext;
use crate::curve::{hex32, point_from_hex};
use crate::digest::ballot_digest as ballot_digest_core;
use crate::error::CryptoError;
use crate::json::{
    ballot_from_json, ballot_to_json, BallotJson, CiphertextJson, FlexUint, TallyResultJson,
};
use crate::tally::{fold_ballots as fold_ballots_core, verify_tally};
use crate::wire::WIRE_VERSION;
use crate::SPEC_ID;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct WasmCtx {
    chain_id: FlexUint,
    election_address: String,
    election_id: FlexUint,
    num_candidates: usize,
}

fn parse_ctx(ctx_json: &str) -> Result<(ElectionContext, usize), JsError> {
    let c: WasmCtx =
        serde_json::from_str(ctx_json).map_err(|e| JsError::new(&format!("context JSON: {e}")))?;
    let ctx = ElectionContext::from_strings(&c.chain_id.0, &c.election_address, &c.election_id.0)
        .map_err(js)?;
    Ok((ctx, c.num_candidates))
}

fn js(e: CryptoError) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen(start)]
pub fn start() {
    console_error_panic_hook::set_once();
}

/// Library / protocol identification, as JSON.
#[wasm_bindgen]
pub fn spec() -> String {
    format!(
        r#"{{"spec":"{}","wireVersion":{},"crate":"evote-crypto {}"}}"#,
        SPEC_ID,
        WIRE_VERSION,
        env!("CARGO_PKG_VERSION")
    )
}

/// Build a one-hot ballot for `choice`. `pk_hex` is the election public key as
/// a single 64-byte hex string (`0x` + x ‖ y). Returns the ballot JSON
/// (spec §6.3). Randomness: browser CSPRNG.
#[wasm_bindgen]
pub fn encrypt_ballot(ctx_json: &str, choice: u32, pk_hex: &str) -> Result<String, JsError> {
    let (ctx, n) = parse_ctx(ctx_json)?;
    let pk = point_from_hex(pk_hex).map_err(js)?;
    let mut rng = rand::rngs::OsRng;
    let ballot = build_ballot(&ctx, choice as usize, n, &pk, &mut rng).map_err(js)?;
    Ok(ballot_to_json(&ballot))
}

/// Verify a ballot JSON completely (shape, every 0/1 OR-proof, sum-to-1).
/// `Ok(false)` = well-formed but proofs fail; `Err` = malformed input.
#[wasm_bindgen]
pub fn verify_ballot(ctx_json: &str, ballot_json: &str, pk_hex: &str) -> Result<bool, JsError> {
    let (ctx, n) = parse_ctx(ctx_json)?;
    let pk = point_from_hex(pk_hex).map_err(js)?;
    let ballot = ballot_from_json(ballot_json).map_err(js)?;
    Ok(verify_ballot_core(&ctx, n, &ballot, &pk).is_ok())
}

/// Re-shape a ballot JSON into the contract-ABI view (`submitVote` arguments).
#[wasm_bindgen]
pub fn ballot_to_abi(ballot_json: &str) -> Result<String, JsError> {
    let ballot = ballot_from_json(ballot_json).map_err(js)?;
    Ok(ballot_to_abi_json(&ballot))
}

/// The Semaphore `message` for this ballot:
/// `uint256(keccak256(abi.encode(electionId, c1x[], c1y[], c2x[], c2y[]))) >> 8`,
/// returned as a 32-byte 0x-hex string (convert with `BigInt(hex)` in JS and
/// pass as the `message` to `generateProof`).
#[wasm_bindgen]
pub fn ballot_digest(ctx_json: &str, ballot_json: &str) -> Result<String, JsError> {
    let (ctx, _) = parse_ctx(ctx_json)?;
    let ballot = ballot_from_json(ballot_json).map_err(js)?;
    Ok(hex32(&ballot_digest_core(&ctx.election_id, &ballot.slots)))
}

/// Why a ballot is invalid, naming the failing slot, or `None` when it is valid.
#[wasm_bindgen]
pub fn ballot_problem(
    ctx_json: &str,
    ballot_json: &str,
    pk_hex: &str,
) -> Result<Option<String>, JsError> {
    let (ctx, n) = parse_ctx(ctx_json)?;
    let pk = point_from_hex(pk_hex).map_err(js)?;
    let ballot = ballot_from_json(ballot_json).map_err(js)?;
    Ok(verify_ballot_core(&ctx, n, &ballot, &pk)
        .err()
        .map(|e| e.to_string()))
}

/// Adds the ballots slot by slot: the encrypted total per candidate, as a JSON array of ciphertexts.
#[wasm_bindgen]
pub fn fold_ballots(num_candidates: usize, ballots_json: &str) -> Result<String, JsError> {
    let ballots: Vec<BallotJson> = serde_json::from_str(ballots_json)
        .map_err(|e| JsError::new(&format!("ballots JSON: {e}")))?;
    let ballots = ballots
        .iter()
        .map(BallotJson::to_ballot)
        .collect::<Result<Vec<_>, _>>()
        .map_err(js)?;
    let totals =
        fold_ballots_core(&ballots, num_candidates).map_err(|e| JsError::new(&e.to_string()))?;
    let totals: Vec<CiphertextJson> = totals.iter().map(CiphertextJson::from_ciphertext).collect();
    Ok(serde_json::to_string(&totals).expect("ciphertexts serialize"))
}

/// Why a published result does not follow from the encrypted totals, or `None` when it does.
#[wasm_bindgen]
pub fn tally_problem(
    ctx_json: &str,
    pk_hex: &str,
    totals_json: &str,
    result_json: &str,
) -> Result<Option<String>, JsError> {
    let (ctx, _) = parse_ctx(ctx_json)?;
    let pk = point_from_hex(pk_hex).map_err(js)?;
    let totals: Vec<CiphertextJson> = serde_json::from_str(totals_json)
        .map_err(|e| JsError::new(&format!("totals JSON: {e}")))?;
    let totals = totals
        .iter()
        .map(CiphertextJson::to_ciphertext)
        .collect::<Result<Vec<_>, _>>()
        .map_err(js)?;
    let result: TallyResultJson = serde_json::from_str(result_json)
        .map_err(|e| JsError::new(&format!("result JSON: {e}")))?;
    let result = result.to_result().map_err(js)?;
    Ok(verify_tally(&ctx, &pk, &totals, &result)
        .err()
        .map(|e| e.to_string()))
}
