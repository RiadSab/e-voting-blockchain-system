import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createPublicClient, http, parseAbi, toEventSelector } from "viem";

const app = "http://localhost:5174";
const { VITE_RPC_URL: rpc, VITE_SERVER_URL: server, VITE_RELAYER_URL: relay, IPFS_API_URL: ipfs, E2E_OUTPUT_DIR: output } = process.env;
const chain = createPublicClient({ transport: http(rpc) });
const tallyCli = resolve("../crypto/target/debug/tally-cli");
const run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: "utf8", timeout: 120_000 });
const voteTopic = toEventSelector("VoteSubmitted(uint256,uint256[],uint256[],uint256[],uint256[],uint256)");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const candidates = ["Ada Demo", "Grace Demo"];

async function login(page, path, user) {
  await page.goto(app + path);
  await page.getByRole("button", { name: "Sign in", exact: true }).last().click();
  await page.locator("#username").fill(user);
  await page.locator("#password").fill(user);
  await page.locator("#kc-login").click();
  await page.waitForURL(app + path);
}

async function setTime(timestamp) {
  await chain.request({ method: "evm_setNextBlockTimestamp", params: [Number(timestamp)] });
  await chain.request({ method: "evm_mine" });
}

async function ready(page, text) {
  await page.getByText(text, { exact: true }).waitFor({ timeout: 90_000 });
}

async function register(path, username, card, checkRole) {
  const context = await browser.newContext({ timezoneId: "UTC", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await login(page, path + "/register", username);
  if (checkRole) {
    await page.goto(app + "/admin");
    await page.getByText(/is not an administrator account/).waitFor();
    await page.goto(app + path + "/register");
  }
  if (checkRole) {
    const badCard = resolve("../infra/mock-cnie/cards/salma-bennani-forged.json");
    const check = page.waitForResponse((res) => res.url().includes("/card") && res.request().method() === "POST");
    await page.locator('input[type="file"]').setInputFiles(badCard);
    assert.ok(!(await check).ok(), "a forged card must be rejected");
  }
  await page.locator('input[type="file"]').setInputFiles(resolve("../infra/mock-cnie/cards", card));
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("list", { name: "Your passphrase" }).waitFor();
  await page.evaluate(() => {
    // Keep the test words in a same-origin window for the anonymous page load.
    const memory = window.open("", "test-voter");
    memory.words = Array.from(document.querySelectorAll(".words li"), (word) => word.textContent);
  });
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator('input[name^="word-"]').first().waitFor();
  await page.evaluate(() => {
    const memory = window.open("", "test-voter");
    for (const input of document.querySelectorAll('input[name^="word-"]')) {
      input.value = memory.words[Number(input.name.slice(5))];
    }
  });
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await ready(page, "You are on the voter list.");
  return page;
}

async function cast(page, path, time, slot) {
  await page.clock.setFixedTime(new Date(Number(time) * 1_000));
  await page.goto(app + path + "/vote");
  await page.getByRole("radio").nth(slot).check();
  await page.evaluate(() => {
    const memory = window.open("", "test-voter");
    document.getElementById("passphrase").value = memory.words.join(" ");
  });
  await page.getByRole("button", { name: "Cast ballot" }).click();
}

async function verify(address, receipt, pruneLogs) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const calls = [];
  context.on("request", (req) => calls.push(new URL(req.url()).origin));
  await context.route(rpc, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const json = route.request().postDataJSON();
    const noHistory = json.method === "eth_getTransactionByHash" ||
      (pruneLogs && json.method === "eth_getLogs" && json.params[0].topics?.includes(voteTopic));
    if (noHistory) {
      await route.fulfill({ json: { jsonrpc: "2.0", id: json.id, error: { code: -32000, message: "History unavailable" } } });
    } else await route.continue();
  });
  await page.goto(app + "/verify/" + address);
  await page.locator(".checks li").last().waitFor({ timeout: 90_000 });
  const statuses = await page.locator(".checks li").evaluateAll((items) => items.map((item) => item.dataset.status));
  assert.deepEqual(statuses, ["ok", "ok", "ok", pruneLogs ? "warn" : "ok", "ok", "ok", "ok"],
    (await page.locator(".checks").innerText()));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.ok(!calls.includes(server) && !calls.includes(process.env.VITE_KEYCLOAK_URL), "verification used an organiser service");
  if (pruneLogs) {
    await ready(page, "Receipt checks need the complete vote history from the chain.");
  } else {
    await page.getByLabel("Your receipt").fill(receipt);
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await ready(page, "Your ballot was found on chain, and its proofs are valid.");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download the report" }).click();
    await (await download).saveAs(join(output, "verification.json"));
  }
  await context.close();
}

const keyDir = mkdtempSync(join(tmpdir(), "evote-demo-key-"));
try {
  assert.equal(await chain.getChainId(), 31337);
  const exports = join(output, "count");
  // The key stays in the test's private temporary directory and is only read by tally-cli.
  const secretPath = join(keyDir, "key.json");
  const publicKey = run(tallyCli, ["keygen", "--out", secretPath]);
  const key = Object.fromEntries([...publicKey.matchAll(/^\s*([xy]):\s*(0x[\da-f]+)/gim)].map(([, name, value]) => [name, value]));
  assert.ok(key.x && key.y, "tally-cli should print two public coordinates");

  const adminContext = await browser.newContext({ timezoneId: "UTC" });
  const admin = await adminContext.newPage();
  await login(admin, "/admin", "admin");
  for (const candidate of candidates) {
    const [first, last] = candidate.split(" ");
    await admin.getByLabel("First name").fill(first);
    await admin.getByLabel("Last name").fill(last);
    await admin.getByRole("button", { name: "Add candidate", exact: true }).click();
    await ready(admin, candidate);
  }
  await admin.getByRole("link", { name: "New election", exact: true }).click();
  await admin.getByLabel("Title", { exact: true }).fill("Phase 5 demo election");
  for (const candidate of candidates) await admin.getByRole("button", { name: "Add " + candidate }).click();
  await admin.getByLabel("x", { exact: true }).fill(key.x);
  await admin.getByLabel("y", { exact: true }).fill(key.y);
  const now = (await chain.getBlock()).timestamp;
  const start = now / 60n * 60n;
  const opens = start + 600n;
  const closes = opens + 900n;
  for (const [name, time] of [["Registration opens", start], ["Registration closes", opens],
    ["Voting opens", opens], ["Voting closes", closes]]) {
    await admin.getByLabel(name).fill(new Date(Number(time) * 1_000).toISOString().slice(0, 16));
  }
  await admin.getByRole("button", { name: "Publish election" }).click();
  await admin.waitForURL((url) => /^\/elections\/[^/]+$/.test(url.pathname), { timeout: 90_000 });
  const path = new URL(admin.url()).pathname;
  const election = await (await fetch(server + "/api/public" + path)).json();
  assert.match(election.contractAddress ?? "", /^0x[\da-f]{40}$/i);
  await adminContext.close();
  console.log("Election created and published");

  const pages = [];
  for (const [i, card] of ["salma-bennani.json", "omar-tazi.json", "youssef-alaoui.json"].entries()) {
    pages.push(await register(path, `voter${i + 1}`, card, i === 0));
  }
  console.log("Three voters registered; forged ID and voter access to admin were refused");

  await setTime(opens + 1n);
  const voteCalls = [];
  pages[0].context().on("request", (req) => {
    const url = new URL(req.url());
    voteCalls.push([url.origin, url.pathname, Boolean(req.headers().authorization)]);
  });
  await pages[0].route(relay + "/api/relay/votes", (route) => {
    const body = route.request().postDataJSON();
    assert.deepEqual(Object.keys(body).sort(), ["c1x", "c1y", "c2x", "c2y", "electionAddress", "semaphoreProof", "slotProofs", "sumProof"]);
    body.sumProof.z = "0";
    return route.continue({ postData: JSON.stringify(body) });
  }, { times: 1 });
  await cast(pages[0], path, opens + 1n, 0);
  await ready(pages[0], "The ballot failed its checks and was not recorded. Reload the page and try again.");

  let receipt;
  for (const [slot, page] of pages.entries()) {
    await cast(page, path, opens + 1n, slot === 0 ? 0 : 1);
    await ready(page, "Your ballot is recorded.");
    receipt ??= await page.locator(".facts dd code").textContent();
  }
  await cast(pages[0], path, opens + 1n, 1);
  await ready(pages[0], "A ballot was already cast with this passphrase. Each passphrase votes once.");
  assert.ok(voteCalls.some(([origin]) => origin === process.env.VITE_MERKLE_URL), "member list request was missing");
  assert.ok(voteCalls.filter(([origin]) => origin === process.env.VITE_MERKLE_URL).every(([, path]) => path.endsWith("/members")));
  assert.ok(voteCalls.every(([origin, path, authenticated]) => !authenticated &&
    origin !== process.env.VITE_KEYCLOAK_URL && (origin !== server || path.startsWith("/api/public/"))));
  const ballotCount = await chain.readContract({
    address: election.contractAddress, abi: parseAbi(["function ballotCount() view returns (uint256)"]), functionName: "ballotCount",
  });
  assert.equal(ballotCount, 3n);
  for (const page of pages) await page.context().close();
  console.log("Three anonymous ballots counted; bad proof and repeat vote were refused");

  await setTime(closes + 1n);
  run("npm", ["run", "tally", "--", "export", "--election", election.contractAddress, "--rpc", rpc, "--out", exports], "../tally");
  const files = ["--election", join(exports, "election.json"), "--ballots", join(exports, "ballots.json")];
  assert.match(run(tallyCli, ["verify", ...files, "--aggregate", join(exports, "aggregate.json")]), /ALL CHECKS PASSED/);
  run(tallyCli, ["tally", ...files, "--key", secretPath, "--out", join(exports, "tally.json")]);
  run(tallyCli, ["bundle", ...files, "--tally", join(exports, "tally.json"), "--out", join(exports, "bundle.json")]);
  assert.match(run("npm", ["run", "tally", "--", "publish", "--dir", exports, "--relayer", relay, "--ipfs", ipfs], "../tally"), /Published counts 1, 2/);
  await verify(election.contractAddress, receipt, false);
  await verify(election.contractAddress, receipt, true);
  console.log("Published 1–2; all seven public checks passed with event history, six passed with pruned vote logs");
} finally {
  rmSync(keyDir, { recursive: true, force: true });
  await browser.close();
}
