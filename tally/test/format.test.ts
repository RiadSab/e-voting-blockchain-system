import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { hex32, toBallot } from "../src/format.ts";

const fixture = JSON.parse(readFileSync("../contracts/test/fixtures/election.json", "utf8"));

test("pads every number to 32 bytes", () => {
  assert.equal(hex32(255n), `0x${"0".repeat(62)}ff`);
});

test("turns submitVote arguments back into the ballot tally-cli reads", () => {
  const vote = fixture.votes[0];
  const big = (values: string[]) => values.map(BigInt);
  const proof = (p: Record<string, string>) =>
    Object.fromEntries(Object.entries(p).map(([k, v]) => [k, BigInt(v)])) as Parameters<typeof toBallot>[5];
  const ballot = toBallot(
    big(vote.c1x), big(vote.c1y), big(vote.c2x), big(vote.c2y),
    vote.slotProofs.map((s: { b0: Record<string, string>; b1: Record<string, string> }) => ({ b0: proof(s.b0), b1: proof(s.b1) })),
    proof(vote.sumProof),
  );
  assert.equal(ballot.slots.length, 3);
  assert.equal(ballot.slots[1]!.c2y, hex32(BigInt(vote.c2y[1])));
  assert.equal(ballot.orProofs[2]!.b1.z, hex32(BigInt(vote.slotProofs[2].b1.z)));
  assert.equal(ballot.sumProof.c, hex32(BigInt(vote.sumProof.c)));
});
