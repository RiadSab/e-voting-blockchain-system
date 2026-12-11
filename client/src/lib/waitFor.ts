import { isSettled, type OperationState } from "../api/types";

// Polls until the chain has accepted or refused the operation.
export async function waitFor<T extends { state: OperationState }>(
  read: () => Promise<T>,
  { interval = 1500, attempts = 80 } = {},
): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    const operation = await read();
    if (isSettled(operation.state)) return operation;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error("This is taking longer than usual. It may still go through: check again before retrying.");
}
