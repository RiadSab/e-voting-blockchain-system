// Finds a coordinate written `x: 0x…` (keygen output) or `"x": "0x…"` (JSON).
export const readCoordinate = (text: string, name: "x" | "y") =>
  text.match(new RegExp(`\\b${name}"?\\s*[:=]\\s*"?(0x[0-9a-fA-F]{1,64})\\b`))?.[1];

// One coordinate of the key, as tally-cli keygen prints it.
export const isCoordinate = (value: string) => /^0x[0-9a-fA-F]{1,64}$/.test(value);

export const toPoint = (x: string, y: string) =>
  `0x${[x, y].map((value) => BigInt(value).toString(16).padStart(64, "0")).join("")}`;
