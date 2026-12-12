import { parseAbi } from "viem";

export const electionAbi = parseAbi([
  "struct CpProof { uint256 a1x; uint256 a1y; uint256 a2x; uint256 a2y; uint256 c; uint256 z; }",
  "struct SlotProof { CpProof b0; CpProof b1; }",
  "struct SemaphoreProof { uint256 merkleTreeDepth; uint256 merkleTreeRoot; uint256 nullifier; uint256 message; uint256 scope; uint256[8] points; }",
  "function submitVote(uint256[] c1x, uint256[] c1y, uint256[] c2x, uint256[] c2y, SlotProof[] slotProofs, CpProof sumProof, SemaphoreProof semaphoreProof)",
  "event VoteSubmitted(uint256 indexed nullifier, uint256[] c1x, uint256[] c1y, uint256[] c2x, uint256[] c2y, uint256 timestamp)",
  "function electionId() view returns (uint256)",
  "function publicKeyX() view returns (uint256)",
  "function publicKeyY() view returns (uint256)",
  "function candidatesCount() view returns (uint256)",
  "function votingEndTime() view returns (uint256)",
  "function ballotCount() view returns (uint256)",
  "function getAggregate() view returns (uint256[], uint256[], uint256[], uint256[])",
]);
