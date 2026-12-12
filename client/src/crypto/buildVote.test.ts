// @vitest-environment node
import { readFileSync } from "node:fs";
import { Group } from "@semaphore-protocol/group";
import { verifyProof } from "@semaphore-protocol/proof";
import { encodeAbiParameters, keccak256 } from "viem";
import { beforeAll, expect, test } from "vitest";
import vectors from "../../../crypto/vectors/vectors-v1.json";
import type { Election } from "../api/types";
import { ballot_digest, initSync, verify_ballot } from "../vendor/evote-crypto/evote_crypto";
import { buildVote, TREE_DEPTH } from "./buildVote";
import { createPassphrase, toCommitment } from "./passphrase";
import { toPoint } from "./publicKey";

const files = { wasm: `public/zk/semaphore-${TREE_DEPTH}.wasm`, zkey: `public/zk/semaphore-${TREE_DEPTH}.zkey` };
const { pk } = vectors.keypair;
const election = {
  ...{ chainId: "31337", onChainId: "1", publicKeyX: pk.x, publicKeyY: pk.y },
  contractAddress: "0x1111111111111111111111111111111111111111",
  candidates: [{}, {}, {}],
} as unknown as Election;

const membershipOf = (members: string[]) => ({ members, root: new Group(members.map(BigInt)).root.toString() });

beforeAll(() => {
  initSync({ module: readFileSync("src/vendor/evote-crypto/evote_crypto_bg.wasm") });
});

test("agrees with the golden vectors", () => {
  for (const { ballot, digest, numCandidates } of vectors.cases) {
    const context = JSON.stringify({ ...vectors.context, numCandidates });
    expect(verify_ballot(context, JSON.stringify(ballot), toPoint(pk.x, pk.y))).toBe(true);
    expect(ballot_digest(context, JSON.stringify(ballot))).toBe(digest);
  }
});

test("builds a provable vote without leaking the passphrase or the choice", async () => {
  const passphrase = createPassphrase();
  const commitment = toCommitment(passphrase);
  const vote = await buildVote({ election, slot: 1, passphrase }, membershipOf(["101", commitment, "103"]), files);

  const uints = { type: "uint256[]" } as const;
  const columns = [vote.c1x, vote.c1y, vote.c2x, vote.c2y].map((column) => column.map(BigInt));
  const encoded = encodeAbiParameters(
    [{ type: "uint256" }, uints, uints, uints, uints],
    [1n, columns[0], columns[1], columns[2], columns[3]],
  );
  expect(BigInt(vote.semaphoreProof.message)).toBe(BigInt(keccak256(encoded)) >> 8n);

  const proof = { ...vote.semaphoreProof, merkleTreeDepth: TREE_DEPTH };
  expect(await verifyProof(proof as Parameters<typeof verifyProof>[0])).toBe(true);

  const sent = JSON.stringify(vote);
  expect(sent).not.toContain(commitment);
  for (const word of passphrase.split(" ")) expect(sent).not.toContain(`"${word}`);
  expect(Object.keys(vote)).toEqual(["electionAddress", "c1x", "c1y", "c2x", "c2y", "slotProofs", "sumProof", "semaphoreProof"]);
  expect(vote.slotProofs).toHaveLength(3);
}, 60_000);

test("refuses a passphrase that is not registered", async () => {
  const vote = buildVote({ election, slot: 0, passphrase: createPassphrase() }, membershipOf(["101"]), files);
  await expect(vote).rejects.toThrow(/not registered/);
});

test("refuses a member list that does not match its root", async () => {
  const passphrase = createPassphrase();
  const vote = buildVote({ election, slot: 0, passphrase }, { members: [toCommitment(passphrase)], root: "1" }, files);
  await expect(vote).rejects.toThrow(/does not match/);
});
