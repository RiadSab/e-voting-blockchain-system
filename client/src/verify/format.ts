// The JSON shapes the Rust crypto reads (crypto/src/json.rs): 32-byte 0x-hex numbers.

export type Hex32 = `0x${string}`;

export interface CpProofJson {
  a1x: Hex32;
  a1y: Hex32;
  a2x: Hex32;
  a2y: Hex32;
  c: Hex32;
  z: Hex32;
}

export interface CiphertextJson {
  c1x: Hex32;
  c1y: Hex32;
  c2x: Hex32;
  c2y: Hex32;
}

export interface BallotJson {
  version: 1;
  slots: CiphertextJson[];
  orProofs: { b0: CpProofJson; b1: CpProofJson }[];
  sumProof: CpProofJson;
}

export interface ResultJson {
  shares: { x: Hex32; y: Hex32 }[];
  proofs: CpProofJson[];
  counts: (number | string)[];
}

// Rust expects JSON integers; chain counts are held as decimal strings to preserve precision.
export function tallyProofInput({ counts, shares, proofs }: ResultJson): string {
  return `{"counts":[${counts.join(",")}],"shares":${JSON.stringify(shares)},"proofs":${JSON.stringify(proofs)}}`;
}

type CpProof = { a1x: bigint; a1y: bigint; a2x: bigint; a2y: bigint; c: bigint; z: bigint };

export const hex32 = (value: bigint): Hex32 => `0x${value.toString(16).padStart(64, "0")}`;

export const cpProof = (p: CpProof): CpProofJson => ({
  a1x: hex32(p.a1x),
  a1y: hex32(p.a1y),
  a2x: hex32(p.a2x),
  a2y: hex32(p.a2y),
  c: hex32(p.c),
  z: hex32(p.z),
});

export function ciphertexts(c1x: readonly bigint[], c1y: readonly bigint[], c2x: readonly bigint[], c2y: readonly bigint[]) {
  return c1x.map((_, i) => ({ c1x: hex32(c1x[i]), c1y: hex32(c1y[i]), c2x: hex32(c2x[i]), c2y: hex32(c2y[i]) }));
}

export const toBallot = (
  c1x: readonly bigint[],
  c1y: readonly bigint[],
  c2x: readonly bigint[],
  c2y: readonly bigint[],
  slotProofs: readonly { b0: CpProof; b1: CpProof }[],
  sumProof: CpProof,
): BallotJson => ({
  version: 1,
  slots: ciphertexts(c1x, c1y, c2x, c2y),
  orProofs: slotProofs.map((s) => ({ b0: cpProof(s.b0), b1: cpProof(s.b1) })),
  sumProof: cpProof(sumProof),
});

// Compares two JSON values, reading every 0x-hex string as a number.
export function sameValues(a: unknown, b: unknown): boolean {
  const normal = (v: unknown): unknown =>
    typeof v === "string" && /^0x[0-9a-fA-F]+$/.test(v) ? BigInt(v).toString()
      : typeof v === "number" || typeof v === "bigint" ? String(v)
      : Array.isArray(v) ? v.map(normal)
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, normal(x)]))
      : v;
  return JSON.stringify(normal(a)) === JSON.stringify(normal(b));
}
