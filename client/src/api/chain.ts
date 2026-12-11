import { createPublicClient, http, parseAbi } from "viem";
import { config } from "../config";
import type { Election } from "./types";

const abi = parseAbi([
  "function finalTallyPublished() view returns (uint256)",
  "function getFinalTally() view returns (uint256[])",
  "event VoteSubmitted(uint256[] c1x, uint256[] c1y, uint256[] c2x, uint256[] c2y, uint256 timestamp)",
]);

const client = createPublicClient({ transport: http(config.rpcUrl) });

export interface Tally {
  publishedAt: number;
  counts: bigint[];
}

export async function getTally({ contractAddress: address }: Election): Promise<Tally | null> {
  const publishedAt = await client.readContract({ address, abi, functionName: "finalTallyPublished" });
  if (publishedAt === 0n) return null;
  const counts = await client.readContract({ address, abi, functionName: "getFinalTally" });
  return { publishedAt: Number(publishedAt), counts: [...counts] };
}

export async function countBallots({ contractAddress: address }: Election): Promise<number> {
  const events = await client.getContractEvents({ address, abi, eventName: "VoteSubmitted", fromBlock: 0n });
  return events.length;
}
