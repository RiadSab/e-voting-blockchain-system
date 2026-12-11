import { createHash } from 'node:crypto';
import { getAddress, isAddress, type Address } from 'viem';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export type Command = { kind: 'create' | 'register' | 'vote' | 'tally'; address?: Address; args: any[] };
const fail = (message: string): never => { throw new ApiError(400, 'MALFORMED', message); };
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Expected an object');
  return value as Record<string, unknown>;
}
export function exact(b: Record<string, unknown>, fields: string[]) {
  if (Object.keys(b).some(k => !fields.includes(k))) fail('Unexpected request field');
}
export function uint(value: unknown): string {
  if (typeof value !== 'string' || !/^(0x[0-9a-fA-F]+|[0-9]+)$/.test(value) || value.length > 80) fail('Expected uint256 string');
  const n = BigInt(value as string);
  if (n < 0n || n >= 2n ** 256n) fail('Integer outside uint256');
  return n.toString();
}
export function address(value: unknown): Address {
  if (typeof value !== 'string' || !isAddress(value)) fail('Invalid address');
  return getAddress(value as string);
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.length || value.length > 512) fail('Invalid text');
  return value as string;
}
function hex32(value: unknown): string {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value)) fail('Expected bytes32 hex');
  return (value as string).toLowerCase();
}
function integers(value: unknown, length?: number): string[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 32 || (length && value.length !== length)) fail('Invalid integer array length');
  return (value as unknown[]).map(uint);
}
export function createCommand(value: unknown): Command {
  const b = object(value);
  exact(b, ['ipfsCid', 'metadataHash', 'pkx', 'pky', 'registrationStartTime', 'registrationEndTime', 'startTime', 'endTime', 'candidatesCount', 'tallyVerifier', 'electionAuthority']);
  const times = [b.registrationStartTime, b.registrationEndTime, b.startTime, b.endTime].map(uint);
  const [rs, re, vs, ve] = times.map(BigInt) as [bigint,bigint,bigint,bigint];
  if (!(rs < re && re <= vs && vs < ve)) fail('Invalid election windows');
  const count = uint(b.candidatesCount);
  if (BigInt(count) < 2n || BigInt(count) > 32n) fail('Candidates must be between 2 and 32');
  return { kind: 'create', args: [text(b.ipfsCid), hex32(b.metadataHash), uint(b.pkx), uint(b.pky), ...times, count, address(b.tallyVerifier), address(b.electionAuthority)] };
}
export function registerCommand(target: string, value: unknown): Command {
  const b = object(value); exact(b, ['identityCommitment']);
  return { kind: 'register', address: address(target), args: [uint(b.identityCommitment)] };
}
export function tallyCommand(target: string, value: unknown): Command {
  const b = object(value); exact(b, ['tallies', 'proofCid', 'proofHash']);
  return { kind: 'tally', address: address(target), args: [integers(b.tallies), text(b.proofCid), hex32(b.proofHash)] };
}
export function voteCommand(value: unknown): Command {
  const b = object(value); exact(b, ['electionAddress', 'c1x', 'c1y', 'c2x', 'c2y', 'semaphoreProof']);
  const c1x = integers(b.c1x);
  const p = object(b.semaphoreProof);
  exact(p, ['merkleTreeDepth', 'merkleTreeRoot', 'nullifier', 'message', 'scope', 'points']);
  const depth = uint(p.merkleTreeDepth);
  if (BigInt(depth) < 1n || BigInt(depth) > 32n) fail('Invalid Merkle depth');
  const proof = { merkleTreeDepth: depth, merkleTreeRoot: uint(p.merkleTreeRoot), nullifier: uint(p.nullifier), message: uint(p.message), scope: uint(p.scope), points: integers(p.points, 8) };
  return { kind: 'vote', address: address(b.electionAddress), args: [c1x, integers(b.c1y,c1x.length), integers(b.c2x,c1x.length), integers(b.c2y,c1x.length), proof] };
}
export function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export function key(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(value)) fail('Supply an Idempotency-Key (8–128 letters, digits, underscores or dashes)');
  return value as string;
}
