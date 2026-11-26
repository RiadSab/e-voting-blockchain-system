import { ApiError, type Command } from './protocol';
import { Store, type Operation } from './store';
import type { Hex } from 'viem';
export interface Chain {
  prepare(command: Command): Promise<{ raw: Hex; hash: Hex }>;
  broadcast(raw: Hex): Promise<void>;
  receipt(op: Operation): Promise<{ blockNumber: string; result: Record<string,string>; success: boolean } | undefined>;
}
export class Engine {
  private running = false;
  constructor(readonly store: Store, private chain: Chain) {}
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      for (const op of this.store.pending()) {
        try {
          if (op.state === 'queued') {
            const { raw, hash } = await this.chain.prepare(op.command);
            op.rawTransaction = raw; op.txHash = hash; op.state = 'prepared';
            this.store.save(op); // Persist before any broadcast; retries use these exact bytes.
          }
          if (op.state === 'prepared') {
            op.attempts++; this.store.save(op);
            await this.chain.broadcast(op.rawTransaction!);
            op.state = 'submitted'; this.store.save(op);
          }
          if (op.state === 'submitted') {
            const receipt = await this.chain.receipt(op);
            if (receipt) {
              op.state = receipt.success ? 'confirmed' : 'failed';
              op.blockNumber = receipt.blockNumber; op.result = receipt.result;
              if (!receipt.success) op.error = { code: 'TRANSACTION_REVERTED', message: 'Transaction reverted on chain' };
              this.store.save(op);
            }
          }
        } catch (error) {
          // Only definitive validation/revert failures BEFORE signing are terminal.
          if (error instanceof ApiError && op.state === 'queued') {
            op.state = 'failed'; op.error = { code: error.code, message: error.message }; this.store.save(op);
          } else {
            // An RPC timeout says nothing about acceptance. Keep the hash/raw bytes.
            // Stop allocating nonces until this submission has been reconciled.
            break;
          }
        }
      }
    } finally { this.running = false; }
  }
}
