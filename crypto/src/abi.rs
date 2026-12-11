//! The contract-ABI view of a ballot (docs/plan/05-contracts.md §2):
//! plain uint256 hex fields arranged exactly as `Election.submitVote` takes
//! them, so the relayer/frontend forwards without re-encoding.
//!
//! ```solidity
//! function submitVote(
//!     uint256[] c1x, uint256[] c1y, uint256[] c2x, uint256[] c2y,
//!     SlotProof[] slotProofs,      // { OrBranch b0; OrBranch b1; }
//!     CpProof sumProof,            // { a1x, a1y, a2x, a2y, c, z }
//!     ISemaphore.SemaphoreProof semaProof
//! )
//! ```

use serde::{Deserialize, Serialize};

use crate::ballot::Ballot;
use crate::curve::point_to_hex_xy;
use crate::json::BranchJson;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct SlotProofAbiJson {
    pub b0: BranchJson,
    pub b1: BranchJson,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BallotAbiJson {
    pub c1x: Vec<String>,
    pub c1y: Vec<String>,
    pub c2x: Vec<String>,
    pub c2y: Vec<String>,
    pub slot_proofs: Vec<SlotProofAbiJson>,
    pub sum_proof: BranchJson,
}

pub fn ballot_to_abi(b: &Ballot) -> BallotAbiJson {
    let n = b.slots.len();
    let mut c1x = Vec::with_capacity(n);
    let mut c1y = Vec::with_capacity(n);
    let mut c2x = Vec::with_capacity(n);
    let mut c2y = Vec::with_capacity(n);
    for ct in &b.slots {
        let (x1, y1) = point_to_hex_xy(&ct.c1);
        let (x2, y2) = point_to_hex_xy(&ct.c2);
        c1x.push(x1);
        c1y.push(y1);
        c2x.push(x2);
        c2y.push(y2);
    }
    BallotAbiJson {
        c1x,
        c1y,
        c2x,
        c2y,
        slot_proofs: b
            .or_proofs
            .iter()
            .map(|p| SlotProofAbiJson {
                b0: BranchJson::from_or_branch(&p.b0),
                b1: BranchJson::from_or_branch(&p.b1),
            })
            .collect(),
        sum_proof: BranchJson::from_cp(&b.sum_proof),
    }
}

pub fn ballot_to_abi_json(b: &Ballot) -> String {
    serde_json::to_string(&ballot_to_abi(b)).expect("abi view serialization cannot fail")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ballot::build_ballot;
    use crate::ctx::ElectionContext;
    use crate::elgamal::keygen;
    use rand::thread_rng;

    #[test]
    fn abi_view_shape() {
        let mut rng = thread_rng();
        let kp = keygen(&mut rng);
        let ctx = ElectionContext::new(1, [0; 20], 1);
        let b = build_ballot(&ctx, 1, 3, &kp.pk, &mut rng).unwrap();
        let v: serde_json::Value = serde_json::from_str(&ballot_to_abi_json(&b)).unwrap();
        assert_eq!(v["c1x"].as_array().unwrap().len(), 3);
        assert_eq!(v["slotProofs"].as_array().unwrap().len(), 3);
        assert!(v["slotProofs"][0]["b0"]["a1x"].is_string());
        assert!(v["sumProof"]["z"].is_string());
    }
}
