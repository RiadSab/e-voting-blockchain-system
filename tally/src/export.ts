import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, decodeFunctionData, getAddress, http, type Address } from "viem";
import { electionAbi as abi } from "./abi.ts";
import { ciphertexts, hex32, toBallot, type BallotJson } from "./format.ts";

const BLOCK_RANGE = 5_000n;

export interface ExportOptions {
  rpcUrl: string;
  election: Address;
  fromBlock?: bigint;
  outDir: string;
}

const same = (a: readonly bigint[], b: readonly bigint[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Writes election.json, ballots.json and aggregate.json for tally-cli, after checking nothing is missing. */
export async function exportElection({ rpcUrl, election, fromBlock = 0n, outDir }: ExportOptions) {
  const client = createPublicClient({ transport: http(rpcUrl) });
  const address = getAddress(election);
  const read = <N extends "electionId" | "publicKeyX" | "publicKeyY" | "candidatesCount" | "votingEndTime" | "ballotCount">(
    functionName: N,
  ) => client.readContract({ address, abi, functionName }) as Promise<bigint>;

  const [chainId, latest, electionId, pkx, pky, candidates, votingEnd, ballotCount, aggregate] = await Promise.all([
    client.getChainId(),
    client.getBlock(),
    read("electionId"),
    read("publicKeyX"),
    read("publicKeyY"),
    read("candidatesCount"),
    read("votingEndTime"),
    read("ballotCount"),
    client.readContract({ address, abi, functionName: "getAggregate" }),
  ]);
  // Exporting earlier could miss ballots that are still coming.
  if (latest.timestamp <= votingEnd) {
    throw new Error(`Voting is open until ${new Date(Number(votingEnd) * 1000).toISOString()}. Export after it closes.`);
  }

  const logs = [];
  for (let from = fromBlock; from <= latest.number; from += BLOCK_RANGE) {
    const to = from + BLOCK_RANGE - 1n < latest.number ? from + BLOCK_RANGE - 1n : latest.number;
    logs.push(...(await client.getContractEvents({ address, abi, eventName: "VoteSubmitted", fromBlock: from, toBlock: to })));
  }
  logs.sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex);
  if (BigInt(logs.length) !== ballotCount) {
    throw new Error(`Found ${logs.length} ballots but the contract counted ${ballotCount}. Check --from-block.`);
  }

  // Events hold the ciphertexts; the proofs are only in each transaction's input.
  const ballots: BallotJson[] = [];
  const nullifiers = new Set<bigint>();
  for (const log of logs) {
    const tx = await client.getTransaction({ hash: log.transactionHash });
    if (!tx.to || getAddress(tx.to) !== address) {
      throw new Error(`Ballot ${log.transactionHash} was sent through another contract, which this tool cannot read.`);
    }
    const { functionName, args } = decodeFunctionData({ abi, data: tx.input });
    if (functionName !== "submitVote") throw new Error(`${log.transactionHash} is not a submitVote call.`);
    const [c1x, c1y, c2x, c2y, slotProofs, sumProof, semaphoreProof] = args;
    const event = log.args;
    if (
      !same(c1x, event.c1x!) || !same(c1y, event.c1y!) || !same(c2x, event.c2x!) || !same(c2y, event.c2y!) ||
      semaphoreProof.nullifier !== event.nullifier || nullifiers.has(event.nullifier!)
    ) {
      throw new Error(`Ballot ${log.transactionHash} does not match its event.`);
    }
    nullifiers.add(event.nullifier!);
    ballots.push(toBallot(c1x, c1y, c2x, c2y, slotProofs, sumProof));
  }

  mkdirSync(outDir, { recursive: true });
  const write = (name: string, value: unknown) => writeFileSync(join(outDir, name), JSON.stringify(value, null, 2) + "\n");
  write("election.json", {
    chainId: String(chainId),
    electionAddress: address,
    electionId: electionId.toString(),
    numCandidates: Number(candidates),
    publicKey: { x: hex32(pkx), y: hex32(pky) },
  });
  write("ballots.json", { ballots });
  write("aggregate.json", { aggregate: ciphertexts(...aggregate) });
  return { ballots: ballots.length, candidates: Number(candidates) };
}
