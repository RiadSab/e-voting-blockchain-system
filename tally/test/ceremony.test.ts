// A whole count on a throwaway Anvil: real ballots, real tally-cli, real relayer.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bytesToHex, createPublicClient, createWalletClient, http, parseEventLogs, type Address, type ContractFunctionArgs, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { anvil } from "viem/chains";
import { viemChain } from "../../relayer/src/chain.ts";
import { Engine } from "../../relayer/src/engine.ts";
import { server } from "../../relayer/src/server.ts";
import { Store } from "../../relayer/src/store.ts";
import { electionAbi } from "../src/abi.ts";
import { exportElection } from "../src/export.ts";
import { publishTally } from "../src/publish.ts";

type SubmitArgs = ContractFunctionArgs<typeof electionAbi, "nonpayable", "submitVote">;

const fixture = JSON.parse(readFileSync("../contracts/test/fixtures/election.json", "utf8"));
const vectors = JSON.parse(readFileSync("../crypto/vectors/vectors-v1.json", "utf8"));
const artifact = (name: string) => JSON.parse(readFileSync(`../contracts/out/${name}.sol/${name}.json`, "utf8"));
const toBig = (value: unknown): unknown =>
  typeof value === "string" ? BigInt(value) : Array.isArray(value) ? value.map(toBig)
    : Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, toBig(v)]));

const listen = (app: ReturnType<typeof createServer>) =>
  new Promise<string>((resolve) => app.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(app.address() as { port: number }).port}`)));

function tallyCli(...args: string[]) {
  execFileSync("cargo", ["build", "-q", "--features", "cli", "--bin", "tally-cli"], { cwd: "../crypto" });
  return execFileSync("../crypto/target/debug/tally-cli", args, { encoding: "utf8" });
}

test("export, tally offline, publish: the contract accepts the proven count", { timeout: 300_000 }, async () => {
  const probe = createServer();
  const port = Number(new URL(await listen(probe)).port);
  await new Promise((resolve) => probe.close(resolve));
  const node = spawn("anvil", ["--port", String(port), "--silent"], { stdio: "ignore" });
  const rpcUrl = `http://127.0.0.1:${port}`;
  const client = createPublicClient({ chain: anvil, transport: http(rpcUrl, { retryCount: 0 }) });
  const account = mnemonicToAccount("test test test test test test test test test test test junk");
  const wallet = createWalletClient({ chain: anvil, account, transport: http(rpcUrl) });
  const dir = mkdtempSync(join(tmpdir(), "evote-tally-"));
  const store = new Store(":memory:");
  const pinned: Buffer[] = [];
  const ipfs = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c)).on("end", () => {
      pinned.push(Buffer.concat(chunks));
      res.end(JSON.stringify({ Hash: "bafkreitestbundle" }));
    });
  });
  let relay: ReturnType<typeof server> | undefined;
  let ticking: NodeJS.Timeout | undefined;
  try {
    for (let i = 0; i < 50; i++) {
      try { await client.getChainId(); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    const send = async (hash: Hex) => assert.equal((await client.waitForTransactionReceipt({ hash })).status, "success");
    const mine = async (timestamp: number) => {
      await client.request({ method: "evm_setNextBlockTimestamp" as never, params: [timestamp] as never });
      await client.request({ method: "evm_mine" as never, params: [] as never });
    };

    // Same order as the relayer test, so the election lands where the fixture's proofs expect it.
    const deploy = async (name: string, args: unknown[] = [], poseidon?: Address) => {
      let bytecode: string = artifact(name).bytecode.object;
      if (name === "PoseidonT3") {
        bytecode = createRequire(import.meta.url)("../../contracts/lib/semaphore/node_modules/poseidon-solidity/deploy/PoseidonT3.js").bytecode;
      }
      for (const refs of Object.values(artifact(name).bytecode.linkReferences ?? {}) as Record<string, { start: number; length: number }[]>[]) {
        for (const ref of Object.values(refs).flat()) {
          const start = 2 + ref.start * 2;
          bytecode = bytecode.slice(0, start) + poseidon!.slice(2).toLowerCase() + bytecode.slice(start + ref.length * 2);
        }
      }
      const hash = await wallet.deployContract({ abi: artifact(name).abi, bytecode: bytecode as Hex, args });
      return (await client.waitForTransactionReceipt({ hash })).contractAddress!;
    };
    const poseidon = await deploy("PoseidonT3");
    const semaphore = await deploy("Semaphore", [await deploy("SemaphoreVerifier")], poseidon);
    const factory = await deploy("ElectionFactory", [account.address, semaphore]);
    const now = Number((await client.getBlock()).timestamp);
    await send(await wallet.writeContract({
      address: factory, abi: artifact("ElectionFactory").abi, functionName: "createElection",
      args: ["bafy-test", `0x${"11".repeat(32)}`, BigInt(fixture.publicKey.x), BigInt(fixture.publicKey.y),
        BigInt(now - 1), BigInt(now + 100), BigInt(now + 200), BigInt(now + 1000), 3n, account.address],
    }));
    const election = fixture.electionAddress as Address;
    const electionArtifact = artifact("Election");
    await send(await wallet.writeContract({
      address: election, abi: electionArtifact.abi, functionName: "registerVoters", args: [fixture.members.map(BigInt)],
    }));
    await mine(now + 200);
    for (const vote of fixture.votes) {
      const v = toBig(vote) as Record<string, unknown>;
      const args = [v.c1x, v.c1y, v.c2x, v.c2y, v.slotProofs, v.sumProof, v.semaphoreProof] as unknown as SubmitArgs;
      await send(await wallet.writeContract({ address: election, abi: electionAbi, functionName: "submitVote", args }));
    }

    await assert.rejects(exportElection({ rpcUrl, election, outDir: dir }), /Voting is open/);
    await mine(now + 1001);
    const afterVotes = (await client.getBlockNumber()) + 1n;
    await mine(now + 1002);
    await assert.rejects(exportElection({ rpcUrl, election, fromBlock: afterVotes, outDir: dir }), /Found 0 ballots but the contract counted 3/);
    assert.deepEqual(await exportElection({ rpcUrl, election, outDir: dir }), { ballots: 3, candidates: 3 });

    // What the key holder runs offline.
    const file = (name: string) => join(dir, name);
    writeFileSync(file("key.json"), JSON.stringify({ spec: vectors.spec, sk: vectors.keypair.sk, pk: vectors.keypair.pk }));
    assert.match(tallyCli("verify", "--election", file("election.json"), "--ballots", file("ballots.json"), "--aggregate", file("aggregate.json")), /ALL CHECKS PASSED/);
    tallyCli("tally", "--election", file("election.json"), "--ballots", file("ballots.json"), "--key", file("key.json"), "--out", file("tally.json"));
    tallyCli("bundle", "--election", file("election.json"), "--ballots", file("ballots.json"), "--tally", file("tally.json"), "--out", file("bundle.json"));
    rmSync(file("key.json"));

    const chain = viemChain({ rpcUrl, chainId: 31337, factory, privateKey: bytesToHex(account.getHdKey().privateKey!), confirmations: 1 });
    const engine = new Engine(store, chain);
    relay = server(store, "test-service-token-".repeat(3), []);
    const relayerUrl = await listen(relay);
    ticking = setInterval(() => void engine.tick(), 100);
    const result = await publishTally({ dir, relayerUrl, ipfsApiUrl: await listen(ipfs) });

    assert.deepEqual(result.counts, ["1", "2", "0"]);
    assert.ok(pinned[0]!.includes(readFileSync(file("bundle.json"))));
    assert.deepEqual(await client.readContract({ address: election, abi: electionArtifact.abi, functionName: "getFinalTally" }), [1n, 2n, 0n]);
    const receipt = await client.getTransactionReceipt({ hash: result.txHash as Hex });
    const [published] = parseEventLogs({ abi: electionArtifact.abi, logs: receipt.logs, eventName: "TallyPublished" }) as unknown as { args: { bundleCid: string } }[];
    assert.equal(published!.args.bundleCid, "bafkreitestbundle");
  } finally {
    clearInterval(ticking);
    if (relay) await new Promise((resolve) => relay!.close(resolve));
    ipfs.close();
    store.close();
    node.kill("SIGTERM");
    rmSync(dir, { recursive: true, force: true });
  }
});
