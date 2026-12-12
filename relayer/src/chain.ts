import { createPublicClient, createWalletClient, decodeEventLog, encodeFunctionData, getAddress, keccak256, http, BaseError, ContractFunctionRevertedError, ContractFunctionZeroDataError, AbiDecodingZeroDataError, type Address, type Hex, type Abi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import electionAbi from './abi/Election.json';
import factoryAbi from './abi/ElectionFactory.json';
import semaphoreAbi from './abi/Semaphore.json';
import { ApiError, type Command } from './protocol';
import type { Chain } from './engine';
import type { Operation } from './store';

export function viemChain(config: { rpcUrl: string; chainId: number; factory: Address; privateKey: Hex; confirmations: number }): Chain & { ready(): Promise<void> } {
  const account = privateKeyToAccount(config.privateKey);
  const chain = { id: config.chainId, name: 'evote', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [config.rpcUrl] } } };
  const publicClient = createPublicClient({ chain, transport: http(config.rpcUrl, { retryCount: 2, timeout: 10000 }) });
  const wallet = createWalletClient({ account, chain, transport: http(config.rpcUrl, { retryCount: 0, timeout: 10000 }) });
  const abi = [...electionAbi, ...semaphoreAbi] as Abi;
  const read = (address: Address, functionName: string, args: any[] = [], contractAbi: Abi = abi) => publicClient.readContract({ address, abi: contractAbi, functionName, args });
  return {
    async ready() {
      if (await publicClient.getChainId() !== config.chainId) throw new Error('RPC chain ID mismatch');
      if (!await publicClient.getCode({ address: config.factory })) throw new Error('Factory has no deployed code');
      const authority = await read(config.factory, 'electoralAuthority', [], factoryAbi as Abi) as Address;
      if (getAddress(authority) !== account.address) throw new Error('Transaction signer must match factory electoralAuthority');
    },
    async prepare(command) {
      const target = command.kind === 'create' ? config.factory : command.address!;
      if (command.kind !== 'create') {
        if (!await publicClient.getCode({ address: target })) throw new ApiError(400, 'UNKNOWN_ELECTION', 'Election has no deployed code');
        let id;
        try { id = await read(target, 'electionId'); }
        catch (error) {
          const invalidContract = error instanceof BaseError ? error.walk(e => e instanceof ContractFunctionRevertedError
            || e instanceof ContractFunctionZeroDataError || e instanceof AbiDecodingZeroDataError) : undefined;
          if (invalidContract instanceof ContractFunctionRevertedError || invalidContract instanceof ContractFunctionZeroDataError
            || invalidContract instanceof AbiDecodingZeroDataError)
            throw new ApiError(400, 'UNKNOWN_ELECTION', 'Invalid election contract');
          throw error;
        }
        const known = await read(config.factory, 'getElectionAddress', [id], factoryAbi as Abi) as Address;
        if (getAddress(known) !== target) throw new ApiError(400, 'UNKNOWN_ELECTION', 'Election was not created by configured factory');
      } else if (getAddress(command.args[9]) !== account.address) {
        throw new ApiError(400, 'INVALID_REGISTRAR', 'The registrar must be the transaction signer');
      }
      const functionName = { create: 'createElection', register: 'registerVoter', vote: 'submitVote', tally: 'publishTally' }[command.kind];
      const contractAbi = command.kind === 'create' ? factoryAbi as Abi : abi;
      const args = abiArgs(command);
      try {
        await publicClient.simulateContract({ address: target, abi: contractAbi, functionName, args, account });
      } catch (error) {
        const reverted = error instanceof BaseError ? error.walk(e => e instanceof ContractFunctionRevertedError) : undefined;
        if (reverted instanceof ContractFunctionRevertedError) {
          const name = reverted.data?.errorName ?? '';
          throw new ApiError(422, ERROR_CODES[name] ?? 'CONTRACT_REJECTED', name || reverted.reason || 'Contract rejected transaction');
        }
        throw error;
      }
      const data = encodeFunctionData({ abi: contractAbi, functionName, args });
      const request = await wallet.prepareTransactionRequest({ account, to: target, data });
      const raw = await wallet.signTransaction(request);
      return { raw, hash: keccak256(raw) };
    },
    async broadcast(raw) {
      const hash = keccak256(raw);
      // Reconcile by hash before retrying the same signed bytes.
      try { await publicClient.getTransaction({ hash }); return; } catch (e) {
        if (!(e instanceof BaseError) || !e.name.includes('TransactionNotFound')) throw e;
      }
      try { await publicClient.sendRawTransaction({ serializedTransaction: raw }); }
      catch (e) {
        if (!/already known|known transaction/i.test(String(e))) throw e;
      }
    },
    async receipt(op: Operation) {
      let receipt;
      try { receipt = await publicClient.getTransactionReceipt({ hash: op.txHash! }); }
      catch (e) {
        if (e instanceof BaseError && e.name.includes('TransactionReceiptNotFound')) return undefined;
        throw e;
      }
      if ((await publicClient.getBlockNumber({ cacheTime: 0 })) - receipt.blockNumber + 1n < BigInt(config.confirmations)) return undefined;
      const result: Record<string,string> = {};
      if (op.command.kind === 'create' && receipt.status === 'success') {
        for (const log of receipt.logs) {
          if (log.address.toLowerCase() !== config.factory.toLowerCase()) continue;
          try {
            const decoded = decodeEventLog({ abi: factoryAbi as Abi, eventName: 'ElectionCreated', data: log.data, topics: log.topics });
            const args = decoded.args as any;
            result.electionAddress = args.electionAddress;
            result.electionId = args.electionId.toString();
          } catch { /* Other logs are not factory creation events. */ }
        }
        if (!result.electionAddress) throw new Error('Missing ElectionCreated event');
        result.semaphoreGroupId = String(await read(result.electionAddress as Address, 'semaphoreGroupId'));
      }
      return { success: receipt.status === 'success', blockNumber: receipt.blockNumber.toString(), result };
    },
  };
}
// Contract errors a client can act on, by Solidity error name.
const ERROR_CODES: Record<string, string> = {
  Semaphore__YouAreUsingTheSameNullifierTwice: 'ALREADY_VOTED',
  Semaphore__MerkleTreeRootIsNotPartOfTheGroup: 'NOT_MEMBER',
  Semaphore__InvalidProof: 'INVALID_SEMAPHORE_PROOF',
  LeafAlreadyExists: 'ALREADY_REGISTERED',
  InvalidBallotProof: 'INVALID_BALLOT_PROOF',
  InvalidSumProof: 'INVALID_BALLOT_PROOF',
  BadMessage: 'INVALID_BALLOT_PROOF',
  VotingClosed: 'VOTING_CLOSED',
  RegistrationClosed: 'REGISTRATION_CLOSED',
  VotingNotOver: 'VOTING_NOT_OVER',
  TallyAlreadyPublished: 'TALLY_ALREADY_PUBLISHED',
};

const big = (value: Record<string, string>) => Object.fromEntries(Object.entries(value).map(([k, v]) => [k, BigInt(v)]));

function abiArgs(command: Command): any[] {
  const a = command.args;
  if (command.kind === 'create') return a.map((v,i) => i >= 2 && i <= 8 ? BigInt(v) : v);
  if (command.kind === 'register') return [BigInt(a[0])];
  if (command.kind === 'tally') return [a[0].map(BigInt), a[1].map((p: string[]) => p.map(BigInt)), a[2].map(big), a[3], a[4]];
  const proof = a[6];
  return [...a.slice(0,4).map((v: string[]) => v.map(BigInt)), a[4].map((s: any) => ({ b0: big(s.b0), b1: big(s.b1) })), big(a[5]), {
    merkleTreeDepth: BigInt(proof.merkleTreeDepth), merkleTreeRoot: BigInt(proof.merkleTreeRoot),
    nullifier: BigInt(proof.nullifier), message: BigInt(proof.message), scope: BigInt(proof.scope), points: proof.points.map(BigInt),
  }];
}
