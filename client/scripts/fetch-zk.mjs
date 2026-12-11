// Downloads the Semaphore proving files once, so voters load them from this site.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const BASE = "https://snark-artifacts.pse.dev/semaphore/4.13.0";
const FILES = {
  "semaphore-16.wasm": "06df31461d17db86897fc234f0e6e5f5e2f6add1b8c821b5c6ae75030b3e0d7c",
  "semaphore-16.zkey": "948763c7315a337b7722c0344a28af4be66fbbc618474d6dbe9036e799d1a3b5",
};
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

mkdirSync("public/zk", { recursive: true });
for (const [name, hash] of Object.entries(FILES)) {
  const path = `public/zk/${name}`;
  if (existsSync(path) && sha256(readFileSync(path)) === hash) continue;
  const response = await fetch(`${BASE}/${name}`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== hash) throw new Error(`${name}: unexpected hash ${sha256(data)}`);
  writeFileSync(path, data);
  console.log(`Saved ${path}`);
}
