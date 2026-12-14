import { sha256, type Hex } from "viem";
import { sameValues, type BallotJson, type ResultJson } from "./format";
import type { PublicRecord } from "./record";

export interface AuditBundle {
  ballots: BallotJson[];
  tally: ResultJson;
}

type ChainRecord = Pick<PublicRecord, "chainId" | "address" | "electionId" | "candidates" | "publicKey" | "ballotCount" | "totals">;

export function validateBundle(
  file: Uint8Array, hash: Hex, record: ChainRecord, finalTally: bigint[],
): AuditBundle {
  if (sha256(file) !== hash) throw new Error("The audit file does not match the fingerprint stored with the result.");
  const bundle = JSON.parse(new TextDecoder().decode(file)) as {
    version?: number; type?: string; spec?: string; election?: unknown; aggregate?: unknown;
    ballots?: BallotJson[]; tally?: ResultJson;
  } | null;
  if (bundle?.version !== 1 || bundle.type !== "evote-audit-bundle" || bundle.spec !== "EVOTE/BN254/v1") {
    throw new Error("The audit file uses an unsupported format.");
  }
  const election = {
    chainId: record.chainId,
    electionAddress: record.address,
    electionId: record.electionId,
    numCandidates: record.candidates,
    publicKey: record.publicKey,
  };
  if (!sameValues(bundle.election, election) || !sameValues(bundle.aggregate, record.totals)) {
    throw new Error("The audit file describes a different election or encrypted total.");
  }
  if (!Array.isArray(bundle.ballots) || BigInt(bundle.ballots.length) !== record.ballotCount ||
      !Array.isArray(bundle.tally?.counts) || !bundle.tally.counts.every(Number.isSafeInteger) ||
      !sameValues(bundle.tally.counts, finalTally)) {
    throw new Error("The audit file disagrees with the on-chain ballot count or result.");
  }
  return { ballots: bundle.ballots, tally: bundle.tally };
}
