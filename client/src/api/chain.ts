import { createPublicClient, http, parseAbi } from "viem";
import { config } from "../config";
import type { Election } from "./types";

const abi = parseAbi([
  "function tallyPublishedAt() view returns (uint256)",
  "function getFinalTally() view returns (uint256[])",
  "function ballotCount() view returns (uint256)",
]);

const client = createPublicClient({ transport: http(config.rpcUrl) });

export interface Tally {
  publishedAt: number;
  counts: bigint[];
}

export async function getTally({ contractAddress: address }: Election): Promise<Tally | null> {
  const publishedAt = await client.readContract({ address, abi, functionName: "tallyPublishedAt" });
  if (publishedAt === 0n) return null;
  const counts = await client.readContract({ address, abi, functionName: "getFinalTally" });
  return { publishedAt: Number(publishedAt), counts: [...counts] };
}

export const countBallots = ({ contractAddress: address }: Election) =>
  client.readContract({ address, abi, functionName: "ballotCount" });
