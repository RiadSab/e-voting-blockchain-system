import { parseArgs } from "node:util";
import { isAddress } from "viem";
import { exportElection } from "./export.ts";
import { publishTally } from "./publish.ts";

const usage = `Count an election in three steps:

  1. npm run tally -- export --election <address> [--rpc <url>] [--from-block <n>] [--out <dir>]
  2. Copy the folder to the offline machine that holds the key, then run tally-cli:
       tally-cli verify --election election.json --ballots ballots.json --aggregate aggregate.json
       tally-cli tally  --election election.json --ballots ballots.json --key key.json --out tally.json
       tally-cli bundle --election election.json --ballots ballots.json --tally tally.json --out bundle.json
  3. Bring back tally.json and bundle.json (never key.json), then:
     npm run tally -- publish --dir <dir> [--relayer <url>] [--ipfs <url>]`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    election: { type: "string" },
    rpc: { type: "string", default: "http://127.0.0.1:8545" },
    "from-block": { type: "string", default: "0" },
    out: { type: "string" },
    dir: { type: "string" },
    relayer: { type: "string", default: "http://127.0.0.1:4002" },
    ipfs: { type: "string", default: "http://127.0.0.1:5001" },
  },
});

try {
  if (positionals[0] === "export") {
    const election = values.election ?? "";
    if (!isAddress(election)) throw new Error("Pass the election contract with --election 0x…");
    const outDir = values.out ?? `export-${election.toLowerCase()}`;
    const result = await exportElection({ rpcUrl: values.rpc, election, fromBlock: BigInt(values["from-block"]), outDir });
    console.log(`Exported ${result.ballots} ballots for ${result.candidates} candidates to ${outDir}`);
  } else if (positionals[0] === "publish") {
    if (!values.dir) throw new Error("Pass the folder holding tally.json and bundle.json with --dir");
    const result = await publishTally({ dir: values.dir, relayerUrl: values.relayer, ipfsApiUrl: values.ipfs });
    console.log(`Published counts ${result.counts.join(", ")}\nBundle ${result.cid}\nTransaction ${result.txHash}`);
  } else {
    console.log(usage);
    process.exitCode = positionals.length ? 1 : 0;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
