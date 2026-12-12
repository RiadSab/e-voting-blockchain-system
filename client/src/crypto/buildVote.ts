import { Group } from "@semaphore-protocol/group";
import { generateProof } from "@semaphore-protocol/proof";
import type { Membership } from "../api/members";
import type { VotePayload } from "../api/relay";
import type { Election } from "../api/types";
import { ballot_digest, ballot_to_abi, encrypt_ballot, verify_ballot } from "../vendor/evote-crypto/evote_crypto";
import { toIdentity } from "./passphrase";
import { toPoint } from "./publicKey";

// One fixed depth for every election: room for 65,536 voters with one pair of proving files.
export const TREE_DEPTH = 16;

export type VoteStep = "members" | "encrypt" | "prove";

export interface VoteInput {
  election: Election;
  slot: number;
  passphrase: string;
}

export interface ProvingFiles {
  wasm: string;
  zkey: string;
}

// The caller must have loaded the crypto module first.
export async function buildVote(
  { election, slot, passphrase }: VoteInput,
  { members, root }: Membership,
  files: ProvingFiles,
  onStep: (step: VoteStep) => void = () => {},
): Promise<VotePayload> {
  const identity = toIdentity(passphrase);
  const group = new Group(members.map(BigInt));
  if (group.root.toString() !== root) throw new Error("The member list does not match its root. Try again later.");
  if (group.indexOf(identity.commitment) < 0)
    throw new Error("This passphrase is not registered for this election. Check each word.");

  onStep("encrypt");
  const context = JSON.stringify({
    chainId: election.chainId,
    electionAddress: election.contractAddress,
    electionId: election.onChainId,
    numCandidates: election.candidates.length,
  });
  const publicKey = toPoint(election.publicKeyX, election.publicKeyY);
  const ballot = encrypt_ballot(context, slot, publicKey);
  if (!verify_ballot(context, ballot, publicKey)) throw new Error("The encrypted ballot failed its own check.");

  onStep("prove");
  const message = BigInt(ballot_digest(context, ballot));
  const proof = await generateProof(identity, group, message, BigInt(election.onChainId), TREE_DEPTH, files);

  const { c1x, c1y, c2x, c2y, slotProofs, sumProof } = JSON.parse(ballot_to_abi(ballot));
  return {
    electionAddress: election.contractAddress,
    c1x,
    c1y,
    c2x,
    c2y,
    slotProofs,
    sumProof,
    semaphoreProof: {
      merkleTreeDepth: String(proof.merkleTreeDepth),
      merkleTreeRoot: String(proof.merkleTreeRoot),
      nullifier: String(proof.nullifier),
      message: String(proof.message),
      scope: String(proof.scope),
      points: proof.points.map(String),
    },
  };
}
