import { createPublicClient, decodeFunctionData, getAddress, http, parseAbi, type Address, type Hex } from "viem";
import { config } from "../config";
import { validateBundle, type AuditBundle } from "./bundle";
import { ciphertexts, cpProof, hex32, sameValues, toBallot, type BallotJson, type CiphertextJson, type ResultJson } from "./format";

/** Everything public about one election, read from the chain and IPFS only. */
export interface PublicRecord {
  address: Address;
  chainId: number;
  electionId: bigint;
  publicKey: { x: Hex; y: Hex };
  candidates: number;
  votingEnd: bigint;
  now: bigint;
  registered: bigint;
  factoryKnows: boolean;
  metadata: { cid: string; hash: Hex; file?: Uint8Array; error?: string };
  ballotCount: bigint;
  ballots: { txHash: Hex; nullifier: bigint; ballot: BallotJson }[];
  readProblems: string[];
  historyWarning?: string;
  totals: CiphertextJson[];
  result?: {
    txHash?: Hex;
    json?: ResultJson;
    finalTally: bigint[];
    cid: string;
    audit?: AuditBundle;
    bundleIssue?: { status: "warn" | "fail"; detail: string };
  };
}

const abi = parseAbi([
  "struct CpProof { uint256 a1x; uint256 a1y; uint256 a2x; uint256 a2y; uint256 c; uint256 z; }",
  "struct SlotProof { CpProof b0; CpProof b1; }",
  "struct SemaphoreProof { uint256 merkleTreeDepth; uint256 merkleTreeRoot; uint256 nullifier; uint256 message; uint256 scope; uint256[8] points; }",
  "function submitVote(uint256[] c1x, uint256[] c1y, uint256[] c2x, uint256[] c2y, SlotProof[] slotProofs, CpProof sumProof, SemaphoreProof semaphoreProof)",
  "function publishTally(uint256[] tallies, uint256[2][] shares, CpProof[] decryptionProofs, string bundleCid, bytes32 bundleHash)",
  "event VoteSubmitted(uint256 indexed nullifier, uint256[] c1x, uint256[] c1y, uint256[] c2x, uint256[] c2y, uint256 timestamp)",
  "event TallyPublished(uint256[] tallies, string bundleCid, bytes32 bundleHash)",
  "event ElectionCreated(uint256 indexed electionId, address indexed electionAddress, bytes32 metadataHash, string ipfsCid, uint256 startTime, uint256 endTime)",
  "function electionId() view returns (uint256)",
  "function publicKeyX() view returns (uint256)",
  "function publicKeyY() view returns (uint256)",
  "function candidatesCount() view returns (uint256)",
  "function votingEndTime() view returns (uint256)",
  "function metadataHash() view returns (bytes32)",
  "function ballotCount() view returns (uint256)",
  "function semaphore() view returns (address)",
  "function semaphoreGroupId() view returns (uint256)",
  "function getAggregate() view returns (uint256[], uint256[], uint256[], uint256[])",
  "function getFinalTally() view returns (uint256[])",
  "function tallyPublishedAt() view returns (uint256)",
  "function tallyCid() view returns (string)",
  "function tallyBundleHash() view returns (bytes32)",
  "function getElectionAddress(uint256) view returns (address)",
  "function getMerkleTreeSize(uint256) view returns (uint256)",
]);

const BLOCK_RANGE = 5_000n;

async function download(cid: string): Promise<{ file?: Uint8Array; error?: string }> {
  try {
    const response = await fetch(`${config.ipfsGateway}/${cid}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { error: `IPFS answered ${response.status}` };
    return { file: new Uint8Array(await response.arrayBuffer()) };
  } catch {
    return { error: "IPFS is not reachable" };
  }
}

export async function readRecord(election: Address, onStep: (step: string) => void): Promise<PublicRecord> {
  const address = getAddress(election);
  const client = createPublicClient({ transport: http(config.rpcUrl, { timeout: 6_000, retryCount: 0 }) });
  onStep("Reading the election contract");
  const [chainId, latest, code] = await Promise.all([client.getChainId(), client.getBlock(), client.getCode({ address })]);
  if (!code || code === "0x") throw new Error("No contract exists at this address on this chain.");
  const read = <T>(functionName: string, args: unknown[] = [], at: Address = address) =>
    client.readContract({ address: at, abi, functionName, args, blockNumber: latest.number } as never) as Promise<T>;

  const [electionId, x, y, candidates, votingEnd, metadataHash, ballotCount, aggregate, publishedAt] = await Promise.all([
    read<bigint>("electionId"),
    read<bigint>("publicKeyX"),
    read<bigint>("publicKeyY"),
    read<bigint>("candidatesCount"),
    read<bigint>("votingEndTime"),
    read<Hex>("metadataHash"),
    read<bigint>("ballotCount"),
    read<readonly [bigint[], bigint[], bigint[], bigint[]]>("getAggregate"),
    read<bigint>("tallyPublishedAt"),
  ]);
  const [semaphore, groupId] = await Promise.all([read<Address>("semaphore"), read<bigint>("semaphoreGroupId")]);
  const registered = await read<bigint>("getMerkleTreeSize", [groupId], semaphore);
  const listed = await read<Address>("getElectionAddress", [electionId], config.factoryAddress).catch(() => undefined);
  const factoryKnows = listed !== undefined && getAddress(listed) === address;

  // Logs come in slices, because public nodes refuse very large block ranges.
  const events = async (eventName: "VoteSubmitted" | "TallyPublished" | "ElectionCreated", at: Address, oldest = 0n, args?: object) => {
    const found = [];
    const stopAt = performance.now() + 12_000;
    for (let to = latest.number; to >= oldest; to -= BLOCK_RANGE) {
      if (performance.now() > stopAt) throw new Error("The event history could not be read in time.");
      const from = to - BLOCK_RANGE + 1n > oldest ? to - BLOCK_RANGE + 1n : oldest;
      found.push(...(await client.getContractEvents({ address: at, abi, eventName, args, fromBlock: from, toBlock: to } as never)));
      if (eventName !== "VoteSubmitted" && found.length) break;
    }
    return found as unknown as { transactionHash: Hex; blockNumber: bigint; logIndex: number; args: Record<string, never> }[];
  };

  onStep("Downloading the election description");
  const [created] = await events("ElectionCreated", config.factoryAddress, 0n, { electionAddress: address }).catch(() => []);
  const cid: string = created?.args.ipfsCid ?? "";
  const metadata = { cid, hash: metadataHash, ...(cid ? await download(cid) : { error: "The factory description event is unavailable" }) };

  const record: PublicRecord = {
    address, chainId, electionId, publicKey: { x: hex32(x), y: hex32(y) }, candidates: Number(candidates),
    votingEnd, now: latest.timestamp, registered, factoryKnows, metadata, ballotCount, ballots: [], readProblems: [],
    totals: ciphertexts(...aggregate),
  };
  if (publishedAt !== 0n) {
    onStep("Downloading the audit bundle");
    const [finalTally, bundleCid, bundleHash] = await Promise.all([
      read<bigint[]>("getFinalTally"), read<string>("tallyCid"), read<Hex>("tallyBundleHash"),
    ]);
    const bundle = await download(bundleCid);
    const result: NonNullable<PublicRecord["result"]> = { finalTally, cid: bundleCid };
    record.result = result;
    if (bundle.file) {
      try {
        result.audit = validateBundle(bundle.file, bundleHash, record, finalTally);
      } catch (error) {
        result.bundleIssue = { status: "fail", detail: error instanceof Error ? error.message : "The audit file is invalid." };
      }
    } else {
      result.bundleIssue = { status: "warn", detail: `Could not download the audit file. ${bundle.error}.` };
    }
    const [published] = await events("TallyPublished", address, created?.blockNumber).catch(() => []);
    result.txHash = published?.transactionHash;
    result.json = result.audit?.tally;
    if (!result.json && result.txHash) {
      const tx = await client.getTransaction({ hash: result.txHash }).catch(() => undefined);
      if (tx?.to && getAddress(tx.to) === address) {
        const decoded = decodeFunctionData({ abi, data: tx.input });
        if (decoded.functionName === "publishTally") {
          const [counts, shares, proofs] = decoded.args;
          result.json = { counts: counts.map(String), shares: shares.map(([sx, sy]) => ({ x: hex32(sx), y: hex32(sy) })), proofs: proofs.map(cpProof) };
        }
      }
    }
  }

  onStep("Collecting the ballots");
  const logs = await events("VoteSubmitted", address, created?.blockNumber).catch(() => undefined);
  const votes = (logs ?? []).sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex).map((log) => {
    const { c1x, c1y, c2x, c2y, nullifier } = log.args;
    return { txHash: log.transactionHash, nullifier: nullifier as bigint, slots: ciphertexts(c1x, c1y, c2x, c2y) };
  });
  const audit = record.result?.audit;
  if (audit && (!logs || BigInt(votes.length) < ballotCount)) {
    record.historyWarning = "The node did not return the complete vote history. The audit file supplies the proofs, but receipts and unique voters cannot be checked.";
    return record;
  }
  if (!logs) record.readProblems.push("The node did not return vote events.");
  if (audit && votes.length === audit.ballots.length && votes.every((vote, i) => sameValues(vote.slots, audit.ballots[i]?.slots))) {
    record.ballots = votes.map(({ txHash, nullifier }, i) => ({ txHash, nullifier, ballot: audit.ballots[i] }));
    return record;
  }
  for (const { txHash, nullifier, slots } of votes) {
    const tx = await client.getTransaction({ hash: txHash }).catch(() => undefined);
    if (tx?.to && getAddress(tx.to) === address) {
      const decoded = decodeFunctionData({ abi, data: tx.input });
      if (decoded.functionName === "submitVote") {
        const [c1x, c1y, c2x, c2y, slotProofs, sumProof, proof] = decoded.args;
        const ballot = toBallot(c1x, c1y, c2x, c2y, slotProofs, sumProof);
        if (proof.nullifier === nullifier && sameValues(ballot.slots, slots)) {
          record.ballots.push({ txHash, nullifier, ballot });
          continue;
        }
      }
    }
    record.readProblems.push(`Ballot ${txHash} could not be read or did not match its event.`);
  }
  return record;
}
