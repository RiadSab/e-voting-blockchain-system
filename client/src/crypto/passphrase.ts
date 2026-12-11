import { Identity } from "@semaphore-protocol/identity";
import { english, generateMnemonic } from "viem/accounts";

export const WORD_COUNT = 12;

export const createPassphrase = () => generateMnemonic(english);

export const toWords = (passphrase: string) => passphrase.trim().toLowerCase().split(/\s+/).filter(Boolean);

export const toIdentity = (passphrase: string) => new Identity(toWords(passphrase).join(" "));

export const toCommitment = (passphrase: string) => toIdentity(passphrase).commitment.toString();

// Distinct word positions the voter must type back, in order.
export function pickPositions(count: number, total = WORD_COUNT): number[] {
  const picked = new Set<number>();
  while (picked.size < count) picked.add(crypto.getRandomValues(new Uint32Array(1))[0] % total);
  return [...picked].sort((a, b) => a - b);
}
