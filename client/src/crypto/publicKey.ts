export interface PublicKey {
  x: string;
  y: string;
}

const coordinate = (text: string, name: string) =>
  text.match(new RegExp(`\\b${name}"?\\s*[:=]\\s*"?(0x[0-9a-fA-F]{1,64})\\b`))?.[1];

// Accepts what `tally-cli keygen` prints, or the same values as JSON.
export function parsePublicKey(text: string): PublicKey {
  if (/\bsk\b/i.test(text)) throw new Error("This contains the secret key. Paste only the x and y lines.");
  const x = coordinate(text, "x");
  const y = coordinate(text, "y");
  if (!x || !y) throw new Error("Paste the x and y lines printed by tally-cli keygen.");
  return { x, y };
}

export const toPoint = (x: string, y: string) =>
  `0x${[x, y].map((value) => BigInt(value).toString(16).padStart(64, "0")).join("")}`;
