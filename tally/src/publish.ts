import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAddress } from "viem";
import type { CpProofJson } from "./format.ts";

export interface PublishOptions {
  dir: string;
  relayerUrl: string;
  ipfsApiUrl: string;
}

interface TallyFile {
  election: { electionAddress: string };
  tally: { counts: number[]; shares: { x: string; y: string }[]; proofs: CpProofJson[] };
}

interface Operation {
  operationId: string;
  state: "queued" | "prepared" | "submitted" | "confirmed" | "failed";
  txHash?: string;
  error?: { code: string; message: string };
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message ?? body?.Message ?? `${url} answered ${response.status}`);
  return body as T;
}

export async function addToIpfs(ipfsApiUrl: string, content: Buffer): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(content)]), "bundle.json");
  const added = await call<{ Hash: string }>(`${ipfsApiUrl}/api/v0/add?cid-version=1&pin=true`, { method: "POST", body: form });
  return added.Hash;
}

/** The arguments of publishTally, built from tally-cli's files. */
export function tallyRequest(tally: TallyFile, bundle: Buffer, bundleCid: string) {
  return {
    electionAddress: getAddress(tally.election.electionAddress),
    tallies: tally.tally.counts.map(String),
    shares: tally.tally.shares.map((s) => [s.x, s.y]),
    decryptionProofs: tally.tally.proofs,
    bundleCid,
    bundleHash: `0x${createHash("sha256").update(bundle).digest("hex")}`,
  };
}

/** Pins the audit bundle, then sends the result through the relayer and waits for the chain. */
export async function publishTally({ dir, relayerUrl, ipfsApiUrl }: PublishOptions) {
  const tally = JSON.parse(readFileSync(join(dir, "tally.json"), "utf8")) as TallyFile;
  const bundle = readFileSync(join(dir, "bundle.json"));
  const bundled = JSON.parse(bundle.toString("utf8"));
  if (getAddress(bundled.election.electionAddress) !== getAddress(tally.election.electionAddress)) {
    throw new Error("bundle.json and tally.json are for different elections.");
  }
  const cid = await addToIpfs(ipfsApiUrl, bundle);
  const request = tallyRequest(tally, bundle, cid);
  let operation = await call<Operation>(`${relayerUrl}/api/relay/tallies`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  for (let i = 0; i < 120 && !["confirmed", "failed"].includes(operation.state); i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    operation = await call<Operation>(`${relayerUrl}/api/relay/tallies/${operation.operationId}`);
  }
  if (operation.state !== "confirmed") {
    throw new Error(operation.error ? `${operation.error.code}: ${operation.error.message}` : "Still pending: check again later.");
  }
  return { counts: request.tallies, cid, txHash: operation.txHash };
}
