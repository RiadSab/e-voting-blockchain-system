// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeAll, expect, test } from "vitest";
import vectors from "../../../crypto/vectors/vectors-v1.json";
import { ballot_problem, fold_ballots, initSync, tally_problem } from "../vendor/evote-crypto/evote_crypto";
import { toPoint } from "./publicKey";

const { tally, keypair } = vectors;
const context = JSON.stringify({ ...vectors.context, numCandidates: tally.numCandidates });
const pk = toPoint(keypair.pk.x, keypair.pk.y);

beforeAll(() => {
  initSync({ module: readFileSync("src/vendor/evote-crypto/evote_crypto_bg.wasm") });
});

test("adds the ballots up to the vector totals", () => {
  expect(JSON.parse(fold_ballots(tally.numCandidates, JSON.stringify(tally.ballots)))).toEqual(tally.aggregate);
});

test("accepts the vector result and names what is wrong otherwise", () => {
  const totals = JSON.stringify(tally.aggregate);
  expect(tally_problem(context, pk, totals, JSON.stringify(tally.result))).toBeUndefined();
  const wrong = { ...tally.result, counts: [2, 1, 1] };
  expect(tally_problem(context, pk, totals, JSON.stringify(wrong))).toMatch(/candidate 0/);
});

test("names the slot of a bad ballot", () => {
  const ballot = structuredClone(tally.ballots[0]);
  expect(ballot_problem(context, JSON.stringify(ballot), pk)).toBeUndefined();
  ballot.orProofs[1].b0.z = ballot.orProofs[0].b0.z;
  expect(ballot_problem(context, JSON.stringify(ballot), pk)).toMatch(/slot 1/);
});
