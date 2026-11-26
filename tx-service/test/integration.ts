import { test } from 'node:test';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { createPublicClient, createWalletClient, http, bytesToHex, type Address, type Hex } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { anvil } from 'viem/chains';
import { viemChain } from '../src/chain';
import { Store } from '../src/store';
import { Engine } from '../src/engine';
import { server } from '../src/server';

// Only deterministic local development accounts are used here.
test('Anvil: create, replay, register, anonymous vote, duplicate rejection and tally', { timeout: 90000 }, async () => {
  const probe=createServer(); await new Promise<void>(r=>probe.listen(0,'127.0.0.1',r));
  const port=(probe.address() as any).port; await new Promise<void>(r=>probe.close(()=>r()));
  const node=spawn('anvil',['--port',String(port),'--silent'],{stdio:'ignore'});
  const dir=mkdtempSync(join(tmpdir(),'evote-integration-'));
  const url=`http://127.0.0.1:${port}`;
  const client=createPublicClient({chain:anvil,transport:http(url,{retryCount:0})});
  const account=mnemonicToAccount('test test test test test test test test test test test junk');
  const wallet=createWalletClient({chain:anvil,account,transport:http(url)});
  const store=new Store(join(dir,'tx.sqlite'));
  let app: ReturnType<typeof server> | undefined;
  try {
    let ready=false;
    for(let i=0;i<50;i++){try{await client.getChainId();ready=true;break;}catch{await new Promise(r=>setTimeout(r,100));}}
    assert.ok(ready,'Anvil did not start');
    const artifact=(name:string)=>JSON.parse(readFileSync(`../evote-foundry/out/${name}.sol/${name}.json`,'utf8'));
    const deploy=async(name:string,args:any[]=[],library?:Address)=>{
      const a=artifact(name); let bytecode=a.bytecode.object as string;
      for(const file of Object.values(a.bytecode.linkReferences) as any[]) for(const refs of Object.values(file) as any[]) for(const ref of refs){
        assert.ok(library); const start=2+ref.start*2; bytecode=bytecode.slice(0,start)+library.slice(2).toLowerCase()+bytecode.slice(start+ref.length*2);
      }
      if(name==='PoseidonT3') bytecode=createRequire(process.cwd()+'/package.json')('../evote-foundry/lib/semaphore/node_modules/poseidon-solidity/deploy/PoseidonT3.js').bytecode;
      const hash=await wallet.deployContract({abi:a.abi,bytecode:bytecode as Hex,args});
      const receipt=await client.waitForTransactionReceipt({hash});assert.equal(receipt.status,'success');return receipt.contractAddress!;
    };
    const poseidon=await deploy('PoseidonT3');
    const verifier=await deploy('SemaphoreVerifier');
    const semaphore=await deploy('Semaphore',[verifier],poseidon);
    const factory=await deploy('ElectionFactory',[account.address,semaphore]);
    const chain=viemChain({rpcUrl:url,chainId:31337,factory,privateKey:bytesToHex(account.getHdKey().privateKey!),confirmations:1});
    await chain.ready(); const engine=new Engine(store,chain);
    const token='test-service-token-'.repeat(3); app=server(store,token,[]);
    await new Promise<void>(r=>app!.listen(0,'127.0.0.1',r));
    const base=`http://127.0.0.1:${(app.address() as any).port}`;
    const post=async(path:string,body:any,key?:string)=>{
      const headers: Record<string,string>={'Content-Type':'application/json'};
      if(path.startsWith('/internal/')){headers.Authorization=`Bearer ${token}`; headers['Idempotency-Key']=key!;}
      const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});
      assert.ok(response.ok,await response.clone().text());return response.json() as Promise<any>;
    };
    const settle=async(id:string)=>{
      for(let i=0;i<30;i++){
        await engine.tick();const op=store.get(id)!;
        if(['confirmed','failed'].includes(op.state))return op;
        await new Promise(r=>setTimeout(r,50));
      }
      assert.fail(`Operation did not settle: ${JSON.stringify(store.get(id))}`);
    };
    store.accept('unknown-election',{kind:'register',address:verifier,args:['1']});
    const unknown=await settle('unknown-election');
    assert.equal(unknown.state,'failed'); assert.equal(unknown.error?.code,'UNKNOWN_ELECTION');
    const now=Number((await client.getBlock()).timestamp);
    const create={ipfsCid:'bafy-test',metadataHash:'0x'+'11'.repeat(32),pkx:'1',pky:'2',registrationStartTime:String(now-1),registrationEndTime:String(now+100),startTime:String(now+200),endTime:String(now+1000),candidatesCount:'2',tallyVerifier:account.address,electionAuthority:account.address};
    const accepted=await post('/internal/elections',create,'election-create-1');
    const created=await settle(accepted.operationId);assert.equal(created.state,'confirmed');
    assert.equal((await post('/internal/elections',create,'election-create-1')).txHash,created.txHash);
    const election=created.result!.electionAddress!;
    assert.equal(await client.readContract({address:factory,abi:artifact('ElectionFactory').abi,functionName:'electionCount'}),2n);
    const fixture=JSON.parse(readFileSync('../evote-foundry/test/fixtures/semaphore-proof.json','utf8'));
    for(const [i,member] of fixture.members.entries()){
      const registered=await post(`/internal/elections/${election}/registrations`,{identityCommitment:String(member)},`register-${i}`);
      assert.equal((await settle(registered.operationId)).state,'confirmed');
    }
    await client.request({method:'evm_setNextBlockTimestamp' as any,params:[now+200] as any});
    await client.request({method:'evm_mine' as any,params:[] as any});
    const ballot={electionAddress:election,c1x:fixture.c1x,c1y:fixture.c1y,c2x:fixture.c2x,c2y:fixture.c2y,semaphoreProof:Object.fromEntries(['merkleTreeDepth','merkleTreeRoot','nullifier','message','scope','points'].map(k=>[k,fixture[k]]))};
    const vote=await post('/api/relay/votes',ballot);const voted=await settle(vote.operationId);
    assert.equal(voted.state,'confirmed',JSON.stringify(voted.error));
    assert.equal((await post('/api/relay/votes',ballot)).txHash,voted.txHash);
    // Exercise contract double-vote rejection independently of the HTTP replay cache.
    store.accept('duplicate-vote',{...voted.command});
    const duplicate=await settle('duplicate-vote');assert.equal(duplicate.state,'failed');assert.equal(duplicate.error?.code,'ALREADY_VOTED');
    await client.request({method:'evm_setNextBlockTimestamp' as any,params:[now+1001] as any});await client.request({method:'evm_mine' as any,params:[] as any});
    const tally=await post(`/internal/elections/${election}/tallies`,{tallies:['1','0'],proofCid:'bafy-proof',proofHash:'0x'+'22'.repeat(32)},'publish-tally-1');
    assert.equal((await settle(tally.operationId)).state,'confirmed');
    assert.deepEqual(await client.readContract({address:election as Address,abi:artifact('Election').abi,functionName:'getFinalTally'}),[1n,0n]);
    if (process.env.TEST_JAVA_BRIDGE === '1') {
      const timer=setInterval(()=>void engine.tick(),50);
      try {
        const timestamp=Number((await client.getBlock({cacheTime:0})).timestamp);
        const javaRequest={...create,registrationStartTime:String(timestamp),registrationEndTime:String(timestamp+100),startTime:String(timestamp+200),endTime:String(timestamp+1000)};
        const java=spawn('mvn',['-o','-q','-Dtest=LiveTxServiceTest','test'],{
          cwd:'../evote-backend',stdio:'pipe',env:{...process.env,EVOTE_TEST_TX_URL:base,EVOTE_TEST_TX_TOKEN:token,EVOTE_TEST_CREATE_JSON:JSON.stringify(javaRequest)},
        });
        let output=''; java.stdout.on('data',d=>output+=d);java.stderr.on('data',d=>output+=d);
        const exit=await new Promise<number|null>((r,j)=>{java.once('error',j);java.once('exit',r);});
        assert.equal(exit,0,output);
        assert.equal(await client.readContract({address:factory,abi:artifact('ElectionFactory').abi,functionName:'electionCount'}),3n);
      } finally {clearInterval(timer);await engine.tick();}
    }
  } finally {
    if(app)await new Promise<void>(r=>app!.close(()=>r()));store.close();node.kill('SIGTERM');
    await new Promise<void>(r=>node.once('exit',()=>r()));rmSync(dir,{recursive:true,force:true});
  }
});
