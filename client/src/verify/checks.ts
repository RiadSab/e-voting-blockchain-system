import type { Hex } from "viem";
import { toPoint } from "../crypto/publicKey";
import { sameValues, tallyProofInput, type BallotJson, type CiphertextJson } from "./format";
import type { PublicRecord } from "./record";

export type Status = "ok" | "fail" | "warn" | "skip";

export interface Check {
  id: string;
  label: string;
  status: Status;
  detail: string;
}

/** The Rust crypto, passed in so the checks run the same in a worker and in tests. */
export interface Crypto {
  sha256(file: Uint8Array): Promise<Hex>;
  ballotProblem(context: string, ballot: string, publicKey: string): string | undefined;
  fold(candidates: number, ballots: string): string;
  tallyProblem(context: string, publicKey: string, totals: string, result: string): string | undefined;
}

export interface Verification {
  checks: Check[];
  invalidBallots: Hex[];
}

const plural = (n: number | bigint, word: string) => `${n} ${word}${n == 1 ? "" : "s"}`;
const list = (items: string[]) => items.slice(0, 5).join(" ") + (items.length > 5 ? ` And ${items.length - 5} more.` : "");

function readJson(file: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(file));
  } catch {
    return undefined;
  }
}

export async function verifyRecord(
  record: PublicRecord,
  crypto: Crypto,
  onBallot: (done: number) => void = () => {},
): Promise<Verification> {
  const context = JSON.stringify({
    chainId: String(record.chainId),
    electionAddress: record.address,
    electionId: record.electionId.toString(),
    numCandidates: record.candidates,
  });
  const publicKey = toPoint(record.publicKey.x, record.publicKey.y);
  const checks: Check[] = [];
  const add = (id: string, label: string, status: Status, detail: string) => checks.push({ id, label, status, detail });

  add(
    "contract",
    "The contract is a real election",
    record.factoryKnows ? "ok" : "fail",
    record.factoryKnows
      ? "It was created by the official election factory."
      : "The official factory does not list this contract. Its rules may differ from the published code.",
  );

  const { metadata } = record;
  if (!metadata.file) {
    add("description", "The description was not changed", "warn", `Could not check: ${metadata.error}.`);
  } else if ((await crypto.sha256(metadata.file)) !== metadata.hash) {
    add("description", "The description was not changed", "fail", "The file on IPFS does not match the fingerprint stored on chain.");
  } else {
    const described = readJson(metadata.file) as { candidates?: unknown[]; publicKey?: { x: string; y: string } } | undefined;
    const agrees = described?.candidates?.length === record.candidates && sameValues(described?.publicKey, record.publicKey);
    add(
      "description",
      "The description was not changed",
      agrees ? "ok" : "fail",
      agrees
        ? "The file on IPFS matches its fingerprint on chain, and its key and candidates match the contract."
        : "The file matches its fingerprint, but its key or candidates differ from the contract.",
    );
  }

  const problems: string[] = [];
  const invalidBallots: Hex[] = [];
  const fromAudit = record.historyWarning ? record.result?.audit?.ballots : undefined;
  const ballots: BallotJson[] = fromAudit ?? record.ballots.map((entry) => entry.ballot);
  ballots.forEach((ballot, i) => {
    const txHash = fromAudit ? undefined : record.ballots[i].txHash;
    const problem = crypto.ballotProblem(context, JSON.stringify(ballot), publicKey);
    if (problem) {
      problems.push(`Ballot ${i + 1}${txHash ? ` (${txHash.slice(0, 10)}…)` : ""}: ${problem}.`);
      if (txHash) invalidBallots.push(txHash);
    }
    onBallot(i + 1);
  });
  add(
    "ballots",
    "Every ballot is valid",
    problems.length ? "fail" : BigInt(ballots.length) < record.ballotCount ? "warn" : "ok",
    problems.length
      ? list(problems)
      : ballots.length === 0
        ? record.ballotCount === 0n ? "No ballot has been cast yet." : "The node did not return any ballot proofs."
        : `${plural(ballots.length, "ballot")} checked. Each holds one vote for one candidate.`,
  );

  const nullifiers = new Set(record.ballots.map((b) => b.nullifier));
  const missing = [...record.readProblems];
  if (!fromAudit && BigInt(record.ballots.length) !== record.ballotCount) {
    missing.push(`The contract counted ${record.ballotCount} ballots, but ${record.ballots.length} were found.`);
  }
  if (nullifiers.size !== record.ballots.length) missing.push("The same voter appears more than once.");
  add(
    "complete",
    "Nothing is missing or counted twice",
    missing.length ? "fail" : record.historyWarning ? "warn" : "ok",
    missing.length
      ? list(missing)
      : record.historyWarning ?? (record.ballots.length === 0
        ? `No ballot yet, out of ${plural(record.registered, "registered voter")}.`
        : `${plural(record.ballotCount, "ballot")} from ${plural(record.ballots.length, "different voter")}, out of ${record.registered} registered.`),
  );

  let totalsMatch = false;
  try {
    const folded = JSON.parse(crypto.fold(record.candidates, JSON.stringify(ballots))) as CiphertextJson[];
    totalsMatch = sameValues(folded, record.totals);
  } catch {
    // Malformed ballot encodings can prevent adding the ciphertexts.
  }
  add(
    "totals",
    "The encrypted totals add up",
    totalsMatch ? "ok" : "fail",
    totalsMatch
      ? "Adding up the ballots gives exactly the encrypted totals kept by the contract."
      : "The ballots do not add up to the contract's encrypted totals.",
  );

  const { result } = record;
  if (!result) {
    const open = record.now <= record.votingEnd;
    add("result", "The result is correct", "skip", open ? "Voting has not ended yet." : "The result has not been published yet.");
    add("bundle", "The audit file matches", "skip", "Published with the result.");
    return { checks, invalidBallots };
  }

  const resultProblem = result.json && crypto.tallyProblem(context, publicKey, JSON.stringify(record.totals), tallyProofInput(result.json));
  const shown = sameValues(result.finalTally, result.json?.counts);
  if (!result.json) {
    add("result", "The result is correct", "warn", "The decryption proofs could not be read.");
  } else add(
    "result",
    "The result is correct",
    resultProblem || !shown ? "fail" : "ok",
    resultProblem
      ? `${resultProblem}.`
      : shown
        ? "The decryption proofs match the encrypted totals, so each count is exactly what the ballots contain."
        : "The counts shown by the contract differ from the proven counts.",
  );

  if (result.bundleIssue) {
    add("bundle", "The audit file matches", result.bundleIssue.status, result.bundleIssue.detail);
  } else if (result.audit) {
    const agrees = sameValues(result.audit.ballots, ballots);
    add(
      "bundle",
      "The audit file matches",
      agrees ? "ok" : "fail",
      agrees
        ? fromAudit
          ? "The file matches its fingerprint, and its election, ballot count and result agree with the contract."
          : "The file matches its fingerprint, ballot events and result."
        : "The file matches its fingerprint, but its ballots differ from the chain.",
    );
  }
  return { checks, invalidBallots };
}
