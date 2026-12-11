import type { VotePayload } from "../api/relay";
import type { VoteInput, VoteStep } from "./buildVote";
import type { WorkerMessage } from "./vote.worker";

// Runs in a worker that is destroyed afterwards, along with the passphrase it held.
export function prepareVote(input: VoteInput, onStep: (step: VoteStep) => void): Promise<VotePayload> {
  const worker = new Worker(new URL("./vote.worker.ts", import.meta.url), { type: "module" });
  return new Promise<VotePayload>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if ("step" in data) onStep(data.step);
      else if ("payload" in data) resolve(data.payload);
      else reject(new Error(data.error));
    };
    worker.onerror = () => reject(new Error("The ballot could not be prepared in this browser."));
    worker.postMessage(input);
  }).finally(() => worker.terminate());
}
