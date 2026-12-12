import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ApiError, digest, type Command } from './protocol';

export type State = 'queued' | 'prepared' | 'submitted' | 'confirmed' | 'failed';
export type Operation = {
  operationId: string; fingerprint: string; command: Command; state: State;
  txHash?: `0x${string}`; rawTransaction?: `0x${string}`; blockNumber?: string;
  result?: Record<string,string>; error?: { code: string; message: string }; attempts: number;
};
export class Store {
  private db: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS operations (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
  }
  get(id: string): Operation | undefined {
    const row = this.db.prepare('SELECT data FROM operations WHERE id=?').get(id);
    return row ? JSON.parse(row.data as string) : undefined;
  }
  accept(id: string, command: Command): Operation {
    const fingerprint = digest(command);
    const previous = this.get(id);
    // Refused before signing, so nothing reached the chain: a corrected request may take its place.
    if (previous && !(previous.state === 'failed' && !previous.txHash)) {
      if (previous.fingerprint !== fingerprint) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Key already used with a different request');
      return previous;
    }
    const op: Operation = { operationId: id, fingerprint, command, state: 'queued', attempts: 0 };
    this.save(op); return op;
  }
  save(op: Operation) {
    this.db.prepare('INSERT INTO operations(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(op.operationId, JSON.stringify(op));
  }
  pending(): Operation[] {
    return (this.db.prepare('SELECT data FROM operations ORDER BY rowid').all().map(r => JSON.parse(r.data as string)) as Operation[])
      .filter(o => o.state !== 'confirmed' && o.state !== 'failed');
  }
  close() { this.db.close(); }
}
export function publicOperation(op: Operation) {
  return { operationId: op.operationId, state: op.state, txHash: op.txHash, blockNumber: op.blockNumber, result: op.result, error: op.error };
}
