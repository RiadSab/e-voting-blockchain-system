import type { Address } from "viem";
import type { VerifyMessage } from "./verify.worker";

// Reading and checking run in a worker, so a large election does not freeze the page.
export function runVerification(address: Address, onMessage: (message: VerifyMessage) => void): () => void {
  const worker = new Worker(new URL("./verify.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }: MessageEvent<VerifyMessage>) => {
    onMessage(data);
    if ("record" in data || "error" in data) worker.terminate();
  };
  worker.onerror = () => {
    onMessage({ error: "The check could not run in this browser." });
    worker.terminate();
  };
  worker.postMessage(address);
  return () => worker.terminate();
}
