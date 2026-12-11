import { getMembers } from "../api/members";
import type { VotePayload } from "../api/relay";
import init from "../vendor/evote-crypto/evote_crypto";
import { buildVote, TREE_DEPTH, type VoteInput, type VoteStep } from "./buildVote";

export type WorkerMessage = { step: VoteStep } | { payload: VotePayload } | { error: string };

const send = (message: WorkerMessage) => postMessage(message);
const files = { wasm: `/zk/semaphore-${TREE_DEPTH}.wasm`, zkey: `/zk/semaphore-${TREE_DEPTH}.zkey` };

onmessage = async ({ data }: MessageEvent<VoteInput>) => {
  try {
    send({ step: "members" });
    const [membership] = await Promise.all([getMembers(data.election), init()]);
    send({ payload: await buildVote(data, membership, files, (step) => send({ step })) });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : "The ballot could not be prepared." });
  }
};
