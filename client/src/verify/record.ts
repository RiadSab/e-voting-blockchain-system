import { createPublicClient, decodeFunctionData, getAddress, http, parseAbi, type Address, type Hex } from "viem";
import { config } from "../config";
import { ciphertexts, cpProof, hex32, toBallot, type BallotJson, type CiphertextJson, type ResultJson } from "./format";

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
  totals: CiphertextJson[];
  result?: { txHash: Hex; json: ResultJson; finalTally: bigint[]; cid: string; bundleHash: Hex; bundle?: Uint8Array; bundleError?: string };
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
    const response = await fetch(`${config.ipfsGateway}/${cid}`);
    if (!response.ok) return { error: `IPFS answered ${response.status}` };
    return { file: new Uint8Array(await response.arrayBuffer()) };
  } catch {
    return { error: "IPFS is not reachable" };
  }
}

export async function readRecord(election: Address, onStep: (step: string) => void): Promise<PublicRecord> {
  const address = getAddress(election);
  const client = createPublicClient({ transport: http(config.rpcUrl) });
  const read = <T>(functionName: string, args: unknown[] = [], at: Address = address) =>
    client.readContract({ address: at, abi, functionName, args } as never) as Promise<T>;

  onStep("Reading the election contract");
  if (!(await client.getCode({ address }))) throw new Error("No contract exists at this address on this chain.");
  const [chainId, latest, electionId, x, y, candidates, votingEnd, metadataHash, ballotCount, aggregate, publishedAt] = await Promise.all([
    client.getChainId(),
    client.getBlock(),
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
  const events = async <N extends "VoteSubmitted" | "TallyPublished" | "ElectionCreated">(eventName: N, at: Address, args?: object) => {
    const found = [];
    for (let from = 0n; from <= latest.number; from += BLOCK_RANGE) {
      const to = from + BLOCK_RANGE - 1n < latest.number ? from + BLOCK_RANGE - 1n : latest.number;
      found.push(...(await client.getContractEvents({ address: at, abi, eventName, args, fromBlock: from, toBlock: to } as never)));
    }
    return found as unknown as { transactionHash: Hex; blockNumber: bigint; logIndex: number; args: Record<string, never> }[];
  };

  onStep("Downloading the election description");
  const [created] = await events("ElectionCreated", config.factoryAddress, { electionAddress: address });
  const cid: string = created?.args.ipfsCid ?? "";
  const metadata = { cid, hash: metadataHash, ...(cid ? await download(cid) : { error: "The factory has no description for this election" }) };

  onStep("Collecting the ballots");
  const ballots: PublicRecord["ballots"] = [];
  const readProblems: string[] = [];
  const votes = (await events("VoteSubmitted", address)).sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex);
  for (const log of votes) {
    // Events hold the ciphertexts; the proofs are only in the transaction's input.
    const tx = await client.getTransaction({ hash: log.transactionHash });
    if (!tx.to || getAddress(tx.to) !== address) {
      readProblems.push(`Ballot ${log.transactionHash} was sent through another contract and cannot be read.`);
      continue;
    }
    const { args } = decodeFunctionData({ abi, data: tx.input }) as unknown as { args: [bigint[], bigint[], bigint[], bigint[], never, never, { nullifier: bigint }] };
    const [c1x, c1y, c2x, c2y, slotProofs, sumProof, proof] = args;
    const event = log.args as unknown as { nullifier: bigint; c1x: bigint[]; c1y: bigint[]; c2x: bigint[]; c2y: bigint[] };
    const same = (a: bigint[], b: bigint[]) => a.length === b.length && a.every((v, i) => v === b[i]);
    if (!same(c1x, event.c1x) || !same(c1y, event.c1y) || !same(c2x, event.c2x) || !same(c2y, event.c2y) || proof.nullifier !== event.nullifier) {
      readProblems.push(`Ballot ${log.transactionHash} does not match its event.`);
      continue;
    }
    ballots.push({ txHash: log.transactionHash, nullifier: event.nullifier, ballot: toBallot(c1x, c1y, c2x, c2y, slotProofs, sumProof) });
  }

  let result: PublicRecord["result"];
  if (publishedAt !== 0n) {
    onStep("Reading the published result");
    const [published] = await events("TallyPublished", address);
    const tx = await client.getTransaction({ hash: published.transactionHash });
    const { args } = decodeFunctionData({ abi, data: tx.input }) as unknown as {
      args: [bigint[], (readonly [bigint, bigint])[], Parameters<typeof cpProof>[0][], string, Hex];
    };
    const [counts, shares, proofs] = args;
    const [finalTally, bundleCid, bundleHash] = await Promise.all([read<bigint[]>("getFinalTally"), read<string>("tallyCid"), read<Hex>("tallyBundleHash")]);
    onStep("Downloading the audit bundle");
    const bundle = await download(bundleCid);
    result = {
      txHash: published.transactionHash,
      json: { counts: counts.map(Number), shares: shares.map(([sx, sy]) => ({ x: hex32(sx), y: hex32(sy) })), proofs: proofs.map(cpProof) },
      finalTally: [...finalTally],
      cid: bundleCid,
      bundleHash,
      bundle: bundle.file,
      bundleError: bundle.error,
    };
  }

  return {
    address,
    chainId,
    electionId,
    publicKey: { x: hex32(x), y: hex32(y) },
    candidates: Number(candidates),
    votingEnd,
    now: latest.timestamp,
    registered,
    factoryKnows,
    metadata,
    ballotCount,
    ballots,
    readProblems,
    totals: ciphertexts(...aggregate),
    result,
  };
}
