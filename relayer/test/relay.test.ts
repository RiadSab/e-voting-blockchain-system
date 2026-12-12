import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Store } from '../src/store';
import { server } from '../src/server';
const command = { address: '0x0000000000000000000000000000000000000001' };
test('HTTP separates authenticated commands from anonymous voting and hides internals', async () => {
  const store=new Store(':memory:'); const token='x'.repeat(32);
  const app=server(store,token,['http://localhost:5173']);
  await new Promise<void>(r=>app.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${(app.address() as any).port}`;
  try {
    const path=`/internal/elections/${command.address}/registrations`;
    const headers={'Content-Type':'application/json','Idempotency-Key':'registration-1'};
    assert.equal((await fetch(base+path,{method:'POST',headers,body:'{"identityCommitment":"123"}'})).status,401);
    const res=await fetch(base+path,{method:'POST',headers:{...headers,Authorization:`Bearer ${token}`},body:'{"identityCommitment":"123"}'});
    assert.equal(res.status,202); const op=await res.json() as any;
    assert.equal(op.command,undefined);
    assert.equal((await fetch(base+`/api/relay/votes/${op.operationId}`)).status,404);
    assert.equal((await fetch(base+`/api/relay/tallies/${op.operationId}`)).status,404);
    assert.equal((await fetch(base+`/internal/elections/${command.address}/tallies`,{method:'POST',headers:{...headers,Authorization:`Bearer ${token}`},body:'{}'})).status,404);
    assert.equal((await fetch(base+'/api/relay/votes',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer user-jwt'},body:'{}'})).status,400);
    const ballot={electionAddress:command.address,...(JSON.parse(readFileSync('../contracts/test/fixtures/election.json','utf8'))).votes[0]};
    const vote=()=>fetch(base+'/api/relay/votes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(ballot)}).then(r=>r.json()) as Promise<any>;
    assert.equal((await vote()).operationId,(await vote()).operationId);
    assert.equal((await fetch(base+'/api/relay/votes',{method:'OPTIONS',headers:{Origin:'http://localhost:5173','Access-Control-Request-Method':'POST'}})).status,204);
  } finally { await new Promise<void>(r=>app.close(()=>r())); store.close(); }
});
