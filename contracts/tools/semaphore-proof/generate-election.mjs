// Builds test/fixtures/election.json: three real ballots, their Semaphore proofs and the tally that tally-cli proves.
// The election address is where the relayer integration test deploys its first election.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Group } from "@semaphore-protocol/group";
import { Identity } from "@semaphore-protocol/identity";
import { generateProof } from "@semaphore-protocol/proof";
import { getCreateAddress } from "ethers";

const root = resolve(import.meta.dirname, "../../..");
const wasm = await import(join(root, "client/src/vendor/evote-crypto/evote_crypto.js"));
wasm.initSync({ module: readFileSync(join(root, "client/src/vendor/evote-crypto/evote_crypto_bg.wasm")) });

const ANVIL_ACCOUNT_0 = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
// Nonces 0-3 deploy Poseidon, the verifier, Semaphore and the factory; the factory's first child is election 1.
const factory = getCreateAddress({ from: ANVIL_ACCOUNT_0, nonce: 3 });
const electionAddress = getCreateAddress({ from: factory, nonce: 1 });
const vectors = JSON.parse(readFileSync(join(root, "crypto/vectors/vectors-v1.json"), "utf8"));
const election = { chainId: "31337", electionAddress, electionId: "1", numCandidates: 3 };
const publicKey = vectors.keypair.pk;
const pkHex = `0x${publicKey.x.slice(2)}${publicKey.y.slice(2)}`;
const files = {
  wasm: join(root, "client/public/zk/semaphore-16.wasm"),
  zkey: join(root, "client/public/zk/semaphore-16.zkey"),
};

const voters = [1, 2, 3].map((i) => new Identity(`evote-fixture-voter-${i}`));
const outsider = new Identity("evote-fixture-outsider");
const group = new Group(voters.map((v) => v.commitment));

async function vote(identity, choice, proofGroup = group) {
  const context = JSON.stringify(election);
  const ballot = wasm.encrypt_ballot(context, choice, pkHex);
  const message = BigInt(wasm.ballot_digest(context, ballot));
  const proof = await generateProof(identity, proofGroup, message, 1n, 16, files);
  const abi = JSON.parse(wasm.ballot_to_abi(ballot));
  return {
    ballot: JSON.parse(ballot),
    call: {
      ...abi,
      semaphoreProof: { ...proof, merkleTreeDepth: String(proof.merkleTreeDepth), points: proof.points.map(String) },
    },
  };
}

const choices = [0, 1, 1];
const votes = [];
for (const [i, choice] of choices.entries()) votes.push(await vote(voters[i], choice));
const outsiderVote = await vote(outsider, 0, new Group([...voters.map((v) => v.commitment), outsider.commitment]));

const dir = mkdtempSync(join(tmpdir(), "evote-fixture-"));
try {
  const write = (name, value) => writeFileSync(join(dir, name), JSON.stringify(value));
  write("election.json", { ...election, publicKey });
  write("ballots.json", { ballots: votes.map((v) => v.ballot) });
  write("key.json", { spec: vectors.spec, sk: vectors.keypair.sk, pk: publicKey });
  const cli = (...args) =>
    execFileSync("cargo", ["run", "-q", "--features", "cli", "--bin", "tally-cli", "--", ...args], {
      cwd: join(root, "crypto"),
      encoding: "utf8",
    });
  const path = (name) => join(dir, name);
  cli("tally", "--election", path("election.json"), "--ballots", path("ballots.json"), "--key", path("key.json"), "--out", path("tally.json"));
  cli("bundle", "--election", path("election.json"), "--ballots", path("ballots.json"), "--tally", path("tally.json"), "--out", path("bundle.json"));
  const calldata = JSON.parse(cli("calldata", "--tally", path("tally.json")));
  const tally = {
    tallies: calldata.tallies,
    shares: calldata.shares,
    decryptionProofs: calldata.decProofs.map(([a1x, a1y, a2x, a2y, c, z]) => ({ a1x, a1y, a2x, a2y, c, z })),
    bundleCid: "bafkreifixture",
    bundleHash: `0x${createHash("sha256").update(readFileSync(path("bundle.json"))).digest("hex")}`,
  };

  const fixture = {
    ...election,
    factory,
    publicKey,
    choices,
    members: voters.map((v) => v.commitment.toString()),
    votes: votes.map((v) => v.call),
    outsiderVote: outsiderVote.call,
    tally,
  };
  const out = join(root, "contracts/test/fixtures/election.json");
  writeFileSync(out, JSON.stringify(fixture, null, 2) + "\n");
  console.log(`Wrote ${out} for election ${electionAddress}, counts ${tally.tallies.join(",")}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
// The proof library leaves worker threads running.
process.exit(0);
