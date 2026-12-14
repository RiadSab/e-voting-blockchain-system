import type { Address } from "viem";
import init, { ballot_problem, fold_ballots, tally_problem } from "../vendor/evote-crypto/evote_crypto";
import { verifyRecord, type Crypto, type Verification } from "./checks";
import { readRecord, type PublicRecord } from "./record";

export type VerifyMessage =
  | { step: string }
  | { ballots: { done: number; total: number } }
  | { record: PublicRecord; verification: Verification }
  | { error: string };

const send = (message: VerifyMessage) => postMessage(message);

const crypto: Crypto = {
  sha256: async (file) => {
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", file as Uint8Array<ArrayBuffer>));
    return `0x${[...digest].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  },
  ballotProblem: ballot_problem,
  fold: fold_ballots,
  tallyProblem: tally_problem,
};

onmessage = async ({ data: address }: MessageEvent<Address>) => {
  try {
    const [record] = await Promise.all([readRecord(address, (step) => send({ step })), init()]);
    send({ step: "Checking every ballot" });
    const total = record.historyWarning ? record.result?.audit?.ballots.length ?? 0 : record.ballots.length;
    const verification = await verifyRecord(record, crypto, (done) => {
      if (done === total || done % 25 === 0) send({ ballots: { done, total } });
    });
    send({ record, verification });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : "The election could not be read." });
  }
};
