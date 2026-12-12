import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, publicOperation } from '../src/store';
import { Engine, type Chain } from '../src/engine';
import { ApiError, voteCommand } from '../src/protocol';
const command = { kind: 'register' as const, address: '0x0000000000000000000000000000000000000001' as const, args: ['123'] };

test('retries and restart reuse persisted signed bytes after an ambiguous broadcast', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'evote-tx-'));
  let prepares = 0; const sent: string[] = [];
  const chain: Chain = {
    async prepare() { prepares++; return { raw: '0x1234', hash: '0xabcd' }; },
    async broadcast(raw) { sent.push(raw); if (sent.length === 1) throw new Error('RPC timed out after accepting tx'); },
    async receipt() { return { success: true, blockNumber: '9', result: {} }; },
  };
  let store = new Store(join(dir,'tx.sqlite'));
  store.accept('id', command);
  await new Engine(store,chain).tick();
  assert.equal(store.get('id')?.state, 'prepared'); store.close();
  store = new Store(join(dir,'tx.sqlite'));
  await new Engine(store,chain).tick();
  assert.equal(store.get('id')?.state,'confirmed');
  assert.equal(prepares,1); assert.deepEqual(sent,['0x1234','0x1234']);
  assert.equal((publicOperation(store.get('id')!) as any).rawTransaction, undefined);
  assert.equal(store.accept('id',command).state,'confirmed');
  assert.throws(() => store.accept('id',{...command,args:['456']}), /different request/);
  store.close(); rmSync(dir,{recursive:true,force:true});
});
test('a request refused before signing can be replaced, a sent one cannot', async () => {
  const store = new Store(':memory:');
  store.save({ ...store.accept('id', command), state: 'failed', error: { code: 'INVALID_BALLOT_PROOF', message: 'bad' } });
  assert.equal(store.accept('id', { ...command, args: ['456'] }).state, 'queued');
  store.save({ ...store.get('id')!, state: 'failed', txHash: '0x01' });
  assert.throws(() => store.accept('id', command), /different request/);
  store.close();
});
test('contract rejection is terminal and never broadcast', async () => {
  const store = new Store(':memory:'); store.accept('id',command);
  await new Engine(store, {
    async prepare() { throw new ApiError(422,'ALREADY_REGISTERED','duplicate'); },
    async broadcast() { assert.fail('must not broadcast'); }, async receipt() { return undefined; },
  }).tick();
  assert.equal(store.get('id')?.error?.code,'ALREADY_REGISTERED'); store.close();
});
test('an ambiguous submission blocks later nonce allocation', async () => {
  const store = new Store(':memory:'); store.accept('one',command); store.accept('two',command);
  let prepares=0;
  await new Engine(store, {
    async prepare() { prepares++; return {raw:'0x01',hash:'0x02'}; },
    async broadcast() { throw new Error('offline'); }, async receipt() { return undefined; },
  }).tick();
  assert.equal(prepares,1); assert.equal(store.get('two')?.state,'queued'); store.close();
});
test('mined reverts fail; pending receipts do not resubmit', async () => {
  const store = new Store(':memory:'); store.accept('id',command); let sends=0; let mined=false;
  const chain: Chain = {
    async prepare() { return {raw:'0x01',hash:'0x02'}; }, async broadcast() { sends++; },
    async receipt() { return mined ? {success:false,blockNumber:'1',result:{}} : undefined; },
  };
  const engine=new Engine(store,chain); await engine.tick(); await engine.tick();
  assert.equal(sends,1); assert.equal(store.get('id')?.state,'submitted');
  mined=true; await engine.tick(); assert.equal(store.get('id')?.state,'failed'); store.close();
});
test('vote protocol rejects identity fields, malformed arrays, missing proofs and unsafe numbers', () => {
  const ballot={electionAddress:command.address,...(JSON.parse(readFileSync('../contracts/test/fixtures/election.json','utf8'))).votes[0]};
  assert.equal(voteCommand(ballot).kind,'vote');
  assert.throws(()=>voteCommand({...ballot,passphrase:'secret'}),/Unexpected/);
  assert.throws(()=>voteCommand({...ballot,c1y:['1']}),/array length/);
  assert.throws(()=>voteCommand({...ballot,slotProofs:ballot.slotProofs.slice(1)}),/array length/);
  assert.throws(()=>voteCommand({...ballot,sumProof:{...ballot.sumProof,c:7}}),/uint256 string/);
  assert.throws(()=>voteCommand({...ballot,c1x:[1,2]}),/uint256 string/);
});
