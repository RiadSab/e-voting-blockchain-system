import { readFileSync, writeFileSync } from 'node:fs';
for (const name of ['Election', 'ElectionFactory', 'Semaphore']) {
  const artifact = JSON.parse(readFileSync(new URL(`../../contracts/out/${name}.sol/${name}.json`, import.meta.url)));
  const methods = {
    Election: ['submitVote','registerVoter','publishTally','electionId','semaphoreGroupId','getFinalTally'],
    ElectionFactory: ['createElection','getElectionAddress','electoralAuthority','ElectionCreated'],
    Semaphore: [],
  };
  const abi = artifact.abi.filter(item => item.type === 'error' || methods[name].includes(item.name));
  // Raised by Semaphore's tree library, so absent from its ABI.
  if (name === 'Semaphore') abi.push({ type: 'error', name: 'LeafAlreadyExists', inputs: [] });
  writeFileSync(new URL(`../src/abi/${name}.json`, import.meta.url), JSON.stringify(abi, null, 2) + '\n');
}
