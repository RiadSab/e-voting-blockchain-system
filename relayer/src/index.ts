import { closeSync, openSync, readFileSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { address } from './protocol';
import { viemChain } from './chain';
import { Store } from './store';
import { Engine } from './engine';
import { server } from './server';
import type { Hex } from 'viem';

async function main() {
  const required = (name: string) => { const value = process.env[name]; if (!value) throw new Error(`${name} is required`); return value; };
  const token = required('TX_SERVICE_TOKEN');
  if (token.length < 32) throw new Error('TX_SERVICE_TOKEN must have at least 32 characters');
  const databasePath = resolve(process.env.TX_DATABASE_PATH ?? './data/transactions.sqlite');
  mkdirSync(dirname(databasePath), { recursive: true });
  // One worker per database/signing account. Reject concurrent local instances.
  const lockPath = `${databasePath}.lock`;
  try {
    const pid = Number(readFileSync(lockPath, 'utf8'));
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Invalid worker lock');
    try { process.kill(pid, 0); throw new Error('Transaction worker already running'); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e; }
    unlinkSync(lockPath);
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  const lock = openSync(lockPath, 'wx', 0o600);
  writeFileSync(lock, String(process.pid)); closeSync(lock);
  process.on('exit', () => { try { unlinkSync(lockPath); } catch {} });
  const chainId = Number(required('CHAIN_ID'));
  const confirmations = Number(process.env.TX_CONFIRMATIONS ?? '1');
  if (!Number.isSafeInteger(chainId) || chainId < 1 || !Number.isSafeInteger(confirmations) || confirmations < 1) throw new Error('Invalid chain configuration');
  const chain = viemChain({ rpcUrl: required('RPC_URL'), chainId, factory: address(required('FACTORY_ADDRESS')), privateKey: required('TX_PRIVATE_KEY') as Hex, confirmations });
  await chain.ready();
  const store = new Store(databasePath);
  const engine = new Engine(store, chain);
  let stopped = false;
  const worker = async () => {
    while (!stopped) {
      await engine.tick();
      const prepared = store.pending().find(o => o.state === 'prepared');
      const delay = prepared ? Math.min(30000, 1000 * 2 ** Math.min(prepared.attempts, 5)) : 1000;
      await new Promise(r => setTimeout(r, delay));
    }
  };
  const app = server(store, token, (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(','));
  app.listen(Number(process.env.PORT ?? '4002'), process.env.HOST ?? '127.0.0.1', () => console.log('Transaction service listening'));
  const work = worker();
  const stop = () => { stopped = true; app.close(async () => { await work; store.close(); process.exit(0); }); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
}
main().catch(() => { console.error('Transaction service startup failed; check configuration, signer authority, worker lock and RPC'); process.exit(1); });
