import { expect, test } from "vitest";
import { pickPositions, toCommitment } from "./passphrase";
import { parsePublicKey } from "./publicKey";

test("the same words give the same identity, whatever the spacing or case", () => {
  expect(toCommitment("  Alpha  beta\ngamma ")).toBe(toCommitment("alpha beta gamma"));
});

test("asks for distinct positions in order", () => {
  const positions = pickPositions(3);
  expect(new Set(positions).size).toBe(3);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  expect(positions.every((p) => p >= 0 && p < 12)).toBe(true);
});

test("reads the key printed by tally-cli, or as JSON", () => {
  const key = { x: "0x0a", y: "0x0b" };
  expect(parsePublicKey("public key:\n  x: 0x0a\n  y: 0x0b")).toEqual(key);
  expect(parsePublicKey(JSON.stringify(key))).toEqual(key);
});

test("refuses the secret key file", () => {
  expect(() => parsePublicKey('{"sk":"0x01","pk":{"x":"0x0a","y":"0x0b"}}')).toThrow(/secret key/);
  expect(() => parsePublicKey("hello")).toThrow(/x and y/);
});
