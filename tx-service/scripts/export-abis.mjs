import { readFileSync, writeFileSync } from 'node:fs';
for (const name of ['Election', 'ElectionFactory', 'Semaphore']) {
  const artifact = JSON.parse(readFileSync(new URL(`../../evote-foundry/out/${name}.sol/${name}.json`, import.meta.url)));
  const methods = {
    Election: ['submitVote','registerVoter','onTallyVerified','electionId','semaphoreGroupId','getFinalTally'],
    ElectionFactory: ['createElection','getElectionAddress','electoralAuthority','ElectionCreated'],
    Semaphore: [],
  };
  const abi = artifact.abi.filter(item => item.type === 'error' || methods[name].includes(item.name));
  writeFileSync(new URL(`../src/abi/${name}.json`, import.meta.url), JSON.stringify(abi, null, 2) + '\n');
}
