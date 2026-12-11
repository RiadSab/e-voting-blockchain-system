//! JSON wire forms (docs/plan/04-cryptography.md §6.3) — the REST boundary:
//! browser ↔ relayer, CLI files, audit bundles.
//!
//! All field values are 0x-prefixed hex strings, full-width on output
//! (64 hex chars per coordinate/scalar), left-pad-tolerant on input.
//! Conversions to core types run full validation (on-curve, canonical scalars).

use serde::{Deserialize, Deserializer, Serialize};

use crate::ballot::Ballot;
use crate::ctx::ElectionContext;
use crate::curve::{
    hex32, hex_to_fixed, point_from_hex_xy, point_to_hex_xy, scalar_from_bytes, scalar_to_bytes, G,
};
use crate::elgamal::Ciphertext;
use crate::error::CryptoError;
use crate::sigma::{CpProof, OrBranch, OrProof};
use crate::tally::TallyResult;
use crate::wire::WIRE_VERSION;

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

/// A point as `{x, y}` hex — used for public keys, decryption shares.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct PointJson {
    pub x: String,
    pub y: String,
}

impl PointJson {
    pub fn from_point(p: &G) -> Self {
        let (x, y) = point_to_hex_xy(p);
        Self { x, y }
    }

    pub fn to_point(&self) -> Result<G, CryptoError> {
        point_from_hex_xy(&self.x, &self.y)
    }
}

/// One ciphertext slot.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct CiphertextJson {
    pub c1x: String,
    pub c1y: String,
    pub c2x: String,
    pub c2y: String,
}

impl CiphertextJson {
    pub fn from_ciphertext(ct: &Ciphertext) -> Self {
        let (c1x, c1y) = point_to_hex_xy(&ct.c1);
        let (c2x, c2y) = point_to_hex_xy(&ct.c2);
        Self { c1x, c1y, c2x, c2y }
    }

    pub fn to_ciphertext(&self) -> Result<Ciphertext, CryptoError> {
        Ok(Ciphertext {
            c1: point_from_hex_xy(&self.c1x, &self.c1y)?,
            c2: point_from_hex_xy(&self.c2x, &self.c2y)?,
        })
    }
}

/// A Chaum–Pedersen transcript `(a1, a2, c, z)` — OR-proof branches, the sum
/// proof, and decryption proofs all share this shape.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct BranchJson {
    pub a1x: String,
    pub a1y: String,
    pub a2x: String,
    pub a2y: String,
    pub c: String,
    pub z: String,
}

impl BranchJson {
    fn from_parts(a1: &G, a2: &G, c: &crate::curve::Scalar, z: &crate::curve::Scalar) -> Self {
        let (a1x, a1y) = point_to_hex_xy(a1);
        let (a2x, a2y) = point_to_hex_xy(a2);
        Self {
            a1x,
            a1y,
            a2x,
            a2y,
            c: hex32(&scalar_to_bytes(c)),
            z: hex32(&scalar_to_bytes(z)),
        }
    }

    pub fn from_or_branch(b: &OrBranch) -> Self {
        Self::from_parts(&b.a1, &b.a2, &b.c, &b.z)
    }

    pub fn from_cp(p: &CpProof) -> Self {
        Self::from_parts(&p.a1, &p.a2, &p.c, &p.z)
    }

    fn parts(&self) -> Result<(G, G, crate::curve::Scalar, crate::curve::Scalar), CryptoError> {
        Ok((
            point_from_hex_xy(&self.a1x, &self.a1y)?,
            point_from_hex_xy(&self.a2x, &self.a2y)?,
            scalar_from_bytes(&hex_to_fixed::<32>(&self.c)?)?,
            scalar_from_bytes(&hex_to_fixed::<32>(&self.z)?)?,
        ))
    }

    pub fn to_or_branch(&self) -> Result<OrBranch, CryptoError> {
        let (a1, a2, c, z) = self.parts()?;
        Ok(OrBranch { a1, a2, c, z })
    }

    pub fn to_cp(&self) -> Result<CpProof, CryptoError> {
        let (a1, a2, c, z) = self.parts()?;
        Ok(CpProof { a1, a2, c, z })
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct OrProofJson {
    pub b0: BranchJson,
    pub b1: BranchJson,
}

// ---------------------------------------------------------------------------
// Ballot
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BallotJson {
    pub version: u8,
    pub slots: Vec<CiphertextJson>,
    pub or_proofs: Vec<OrProofJson>,
    pub sum_proof: BranchJson,
}

impl BallotJson {
    pub fn from_ballot(b: &Ballot) -> Self {
        Self {
            version: WIRE_VERSION,
            slots: b
                .slots
                .iter()
                .map(CiphertextJson::from_ciphertext)
                .collect(),
            or_proofs: b
                .or_proofs
                .iter()
                .map(|p| OrProofJson {
                    b0: BranchJson::from_or_branch(&p.b0),
                    b1: BranchJson::from_or_branch(&p.b1),
                })
                .collect(),
            sum_proof: BranchJson::from_cp(&b.sum_proof),
        }
    }

    pub fn to_ballot(&self) -> Result<Ballot, CryptoError> {
        if self.version != WIRE_VERSION {
            return Err(CryptoError::BadVersion(self.version));
        }
        if self.or_proofs.len() != self.slots.len() {
            return Err(CryptoError::Malformed(
                "orProofs length != slots length".into(),
            ));
        }
        Ok(Ballot {
            slots: self
                .slots
                .iter()
                .map(|s| s.to_ciphertext())
                .collect::<Result<_, _>>()?,
            or_proofs: self
                .or_proofs
                .iter()
                .map(|p| {
                    Ok(OrProof {
                        b0: p.b0.to_or_branch()?,
                        b1: p.b1.to_or_branch()?,
                    })
                })
                .collect::<Result<_, CryptoError>>()?,
            sum_proof: self.sum_proof.to_cp()?,
        })
    }
}

pub fn ballot_to_json(b: &Ballot) -> String {
    serde_json::to_string(&BallotJson::from_ballot(b)).expect("ballot serialization cannot fail")
}

pub fn ballot_from_json(s: &str) -> Result<Ballot, CryptoError> {
    let j: BallotJson =
        serde_json::from_str(s).map_err(|e| CryptoError::Malformed(format!("ballot JSON: {e}")))?;
    j.to_ballot()
}

// ---------------------------------------------------------------------------
// Tally
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TallyResultJson {
    pub shares: Vec<PointJson>,
    pub proofs: Vec<BranchJson>,
    pub counts: Vec<u64>,
}

impl TallyResultJson {
    pub fn from_result(t: &TallyResult) -> Self {
        Self {
            shares: t.shares.iter().map(PointJson::from_point).collect(),
            proofs: t.proofs.iter().map(BranchJson::from_cp).collect(),
            counts: t.counts.clone(),
        }
    }

    pub fn to_result(&self) -> Result<TallyResult, CryptoError> {
        Ok(TallyResult {
            shares: self
                .shares
                .iter()
                .map(|s| s.to_point())
                .collect::<Result<_, _>>()?,
            proofs: self
                .proofs
                .iter()
                .map(|p| p.to_cp())
                .collect::<Result<_, _>>()?,
            counts: self.counts.clone(),
        })
    }
}

// ---------------------------------------------------------------------------
// Boundary inputs (CLI files, WASM context)
// ---------------------------------------------------------------------------

/// A uint256-ish JSON field: accepts a number or a string (decimal / 0x-hex).
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct FlexUint(pub String);

impl<'de> Deserialize<'de> for FlexUint {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let v = serde_json::Value::deserialize(d)?;
        match v {
            serde_json::Value::Number(n) => n
                .as_u64()
                .map(|u| FlexUint(u.to_string()))
                .ok_or_else(|| serde::de::Error::custom("expected an integer")),
            serde_json::Value::String(s) => Ok(FlexUint(s)),
            _ => Err(serde::de::Error::custom("expected a number or string")),
        }
    }
}

/// The election definition consumed by the CLI and WASM boundary:
/// context + public key (+ candidate count).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElectionFileJson {
    pub chain_id: FlexUint,
    pub election_address: String,
    pub election_id: FlexUint,
    pub num_candidates: usize,
    /// Optional here so a pure-context use (digest computation) doesn't need it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub public_key: Option<PointJson>,
}

impl ElectionFileJson {
    pub fn context(&self) -> Result<ElectionContext, CryptoError> {
        ElectionContext::from_strings(
            &self.chain_id.0,
            &self.election_address,
            &self.election_id.0,
        )
    }

    pub fn public_key(&self) -> Result<G, CryptoError> {
        self.public_key
            .as_ref()
            .ok_or_else(|| CryptoError::Malformed("election file is missing publicKey".into()))?
            .to_point()
    }
}

/// Ballots file: `{"ballots": [...]}` or a bare array — both accepted.
#[derive(Clone, Debug, Deserialize)]
#[serde(untagged)]
pub enum BallotsFileJson {
    Wrapped { ballots: Vec<BallotJson> },
    Bare(Vec<BallotJson>),
}

impl BallotsFileJson {
    pub fn into_ballots(self) -> Result<Vec<Ballot>, CryptoError> {
        let list = match self {
            BallotsFileJson::Wrapped { ballots } => ballots,
            BallotsFileJson::Bare(b) => b,
        };
        list.iter().map(|b| b.to_ballot()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ballot::{build_ballot, verify_ballot};
    use crate::elgamal::keygen;
    use rand::thread_rng;

    #[test]
    fn ballot_json_round_trip() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let ctx = ElectionContext::new(11155111, [5; 20], 12);
        let b = build_ballot(&ctx, 1, 3, &kp.pk, &mut rng).unwrap();
        let s = ballot_to_json(&b);
        let back = ballot_from_json(&s).unwrap();
        assert_eq!(back, b);
        verify_ballot(&ctx, 3, &back, &kp.pk).unwrap();
    }

    #[test]
    fn json_field_names_match_frozen_spec() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let ctx = ElectionContext::new(1, [5; 20], 1);
        let b = build_ballot(&ctx, 0, 2, &kp.pk, &mut rng).unwrap();
        let v: serde_json::Value = serde_json::from_str(&ballot_to_json(&b)).unwrap();
        assert!(v["slots"][0]["c1x"].is_string());
        assert!(v["orProofs"][0]["b0"]["a1x"].is_string());
        assert!(v["orProofs"][0]["b1"]["z"].is_string());
        assert!(v["sumProof"]["c"].is_string());
        assert_eq!(v["version"], 1);
    }

    #[test]
    fn election_file_parses_flexible_numbers() {
        let raw = r#"{
            "chainId": 31337,
            "electionAddress": "0x00000000000000000000000000000000000000ff",
            "electionId": "0x2a",
            "numCandidates": 3,
            "publicKey": {"x": "0x1", "y": "0x2"}
        }"#;
        let f: ElectionFileJson = serde_json::from_str(raw).unwrap();
        let ctx = f.context().unwrap();
        assert_eq!(ctx.election_id[31], 42);
        assert!(f.public_key().is_ok()); // (1,2) is the generator — on curve
    }

    #[test]
    fn ballots_file_accepts_both_shapes() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let ctx = ElectionContext::new(1, [5; 20], 1);
        let b = BallotJson::from_ballot(&build_ballot(&ctx, 0, 2, &kp.pk, &mut rng).unwrap());
        let wrapped = serde_json::json!({ "ballots": [b] }).to_string();
        let bare = serde_json::json!([b]).to_string();
        for s in [wrapped, bare] {
            let f: BallotsFileJson = serde_json::from_str(&s).unwrap();
            assert_eq!(f.into_ballots().unwrap().len(), 1);
        }
    }
}
