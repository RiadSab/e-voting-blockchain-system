// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Hex } from "viem";
import { beforeAll, expect, test } from "vitest";
import fixture from "../../../contracts/test/fixtures/election.json";
import { ballot_problem, fold_ballots, initSync, tally_problem } from "../vendor/evote-crypto/evote_crypto";
import { validateBundle } from "./bundle";
import { verifyRecord, type Crypto } from "./checks";
import { toBallot, type CiphertextJson } from "./format";
import type { PublicRecord } from "./record";

const crypto: Crypto = {
  sha256: async (file) => `0x${createHash("sha256").update(file).digest("hex")}`,
  ballotProblem: ballot_problem,
  fold: fold_ballots,
  tallyProblem: tally_problem,
};
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const hash = (file: Uint8Array) => `0x${createHash("sha256").update(file).digest("hex")}` as Hex;
const big = (p: Record<string, string>) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, BigInt(v)])) as never;

beforeAll(() => {
  initSync({ module: readFileSync("src/vendor/evote-crypto/evote_crypto_bg.wasm") });
});

/** The fixture election as the reader would see it on chain: three ballots and a proven 1, 2, 0. */
function honestRecord(): PublicRecord {
  const ballots = fixture.votes.map((v, i) => ({
    txHash: `0x${String(i + 1).padStart(64, "0")}` as Hex,
    nullifier: BigInt(v.semaphoreProof.nullifier),
    ballot: toBallot(
      v.c1x.map(BigInt), v.c1y.map(BigInt), v.c2x.map(BigInt), v.c2y.map(BigInt),
      v.slotProofs.map((s) => ({ b0: big(s.b0), b1: big(s.b1) })), big(v.sumProof),
    ),
  }));
  const totals = JSON.parse(fold_ballots(3, JSON.stringify(ballots.map((b) => b.ballot)))) as CiphertextJson[];
  const json = {
    counts: fixture.tally.tallies.map(Number),
    shares: fixture.tally.shares.map(([x, y]) => ({ x: x as Hex, y: y as Hex })),
    proofs: fixture.tally.decryptionProofs as never,
  };
  const metadata = bytes({ candidates: [{}, {}, {}], publicKey: fixture.publicKey });
  const record: PublicRecord = {
    address: fixture.electionAddress as Hex,
    chainId: 31337,
    electionId: 1n,
    publicKey: fixture.publicKey as { x: Hex; y: Hex },
    candidates: 3,
    votingEnd: 100n,
    now: 200n,
    registered: 3n,
    factoryKnows: true,
    metadata: { cid: "bafymetadata", hash: hash(metadata), file: metadata },
    ballotCount: 3n,
    ballots,
    readProblems: [],
    totals,
  };
  const finalTally = [1n, 2n, 0n];
  const file = bytes({
    version: 1, type: "evote-audit-bundle", spec: "EVOTE/BN254/v1",
    election: { chainId: "31337", electionAddress: record.address, electionId: "1", numCandidates: 3, publicKey: record.publicKey },
    aggregate: totals, ballots: ballots.map((b) => b.ballot), tally: json,
  });
  record.result = { txHash: "0xabc", json, finalTally, cid: "bafybundle", audit: validateBundle(file, hash(file), record, finalTally) };
  return record;
}

const statuses = async (record: PublicRecord) =>
  Object.fromEntries((await verifyRecord(record, crypto)).checks.map((c) => [c.id, c.status]));

test("an honest election passes every check", async () => {
  expect(await statuses(honestRecord())).toEqual({
    contract: "ok", description: "ok", ballots: "ok", complete: "ok", totals: "ok", result: "ok", bundle: "ok",
  });
});

test("a contract the factory does not know fails", async () => {
  expect((await statuses({ ...honestRecord(), factoryKnows: false })).contract).toBe("fail");
});

test("a changed description fails", async () => {
  const record = honestRecord();
  record.metadata.file = bytes({ candidates: [{}, {}], publicKey: fixture.publicKey });
  expect((await statuses(record)).description).toBe("fail");
});

test("a ballot with a broken proof fails and is named", async () => {
  const record = honestRecord();
  record.ballots[1].ballot.orProofs[0].b0.z = record.ballots[1].ballot.orProofs[0].b1.z;
  const { checks, invalidBallots } = await verifyRecord(record, crypto);
  expect(checks.find((c) => c.id === "ballots")).toMatchObject({ status: "fail", detail: expect.stringMatching(/Ballot 2/) });
  expect(invalidBallots).toEqual([record.ballots[1].txHash]);
});

test("a missing ballot breaks completeness and the totals", async () => {
  const record = honestRecord();
  record.ballots.pop();
  const result = await statuses(record);
  expect([result.complete, result.totals]).toEqual(["fail", "fail"]);
});

test("a voter counted twice fails", async () => {
  const record = honestRecord();
  record.ballots[2].nullifier = record.ballots[0].nullifier;
  expect((await statuses(record)).complete).toBe("fail");
});

test("a count that differs from the proofs fails", async () => {
  expect((await statuses({ ...honestRecord(), result: { ...honestRecord().result!, finalTally: [2n, 1n, 0n] } })).result).toBe("fail");
  const wrongProof = honestRecord();
  wrongProof.result!.json!.counts = [2, 1, 0];
  expect((await statuses(wrongProof)).result).toBe("fail");
});

test("decryption proofs can be checked using chain counts held as decimal strings", async () => {
  const record = honestRecord();
  record.result!.json!.counts = record.result!.finalTally.map(String);
  expect((await statuses(record)).result).toBe("ok");
});

test("a changed audit file is rejected before its contents are used", async () => {
  const changed = honestRecord();
  const file = bytes({ ballots: [], tally: changed.result!.json });
  expect(() => validateBundle(file, hash(bytes({})), changed, changed.result!.finalTally)).toThrow(/fingerprint/);
  changed.result!.audit!.ballots.pop();
  expect((await statuses(changed)).bundle).toBe("fail");
  const offline = honestRecord();
  offline.result = { ...offline.result!, audit: undefined, bundleIssue: { status: "warn", detail: "IPFS is not reachable" } };
  expect((await statuses(offline)).bundle).toBe("warn");
});

test("a history gap can use the audit proofs but cannot confirm individual receipts", async () => {
  const record = honestRecord();
  record.ballots = [];
  record.historyWarning = "Vote history was unavailable.";
  const result = await statuses(record);
  expect(result).toEqual({ contract: "ok", description: "ok", ballots: "ok", complete: "warn", totals: "ok", result: "ok", bundle: "ok" });
  record.result!.audit!.ballots[0].orProofs[0].b0.z = "0x0";
  expect((await statuses(record)).ballots).toBe("fail");
});

test("before the result, the last two checks wait", async () => {
  const result = await statuses({ ...honestRecord(), result: undefined, now: 50n });
  expect([result.result, result.bundle]).toEqual(["skip", "skip"]);
});
