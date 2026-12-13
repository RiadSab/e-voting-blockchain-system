import { expect, test } from "vitest";
import { pickPositions, toCommitment } from "./passphrase";
import { isCoordinate, readCoordinate } from "./publicKey";

test("the same words give the same identity, whatever the spacing or case", () => {
  expect(toCommitment("  Alpha  beta\ngamma ")).toBe(toCommitment("alpha beta gamma"));
});

test("asks for distinct positions in order", () => {
  const positions = pickPositions(3);
  expect(new Set(positions).size).toBe(3);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  expect(positions.every((p) => p >= 0 && p < 12)).toBe(true);
});

test("reads each coordinate printed by tally-cli, or as JSON", () => {
  const printed = "public key:\n  x: 0x0a\n  y: 0x0b";
  expect([readCoordinate(printed, "x"), readCoordinate(printed, "y")]).toEqual(["0x0a", "0x0b"]);
  expect(readCoordinate(JSON.stringify({ x: "0x0a" }), "x")).toBe("0x0a");
  expect(readCoordinate("y: 0x0b", "x")).toBeUndefined();
});

test("accepts only 0x coordinates of up to 32 bytes", () => {
  expect(isCoordinate("0x0a")).toBe(true);
  expect(isCoordinate("0a")).toBe(false);
  expect(isCoordinate(`0x${"f".repeat(65)}`)).toBe(false);
});
