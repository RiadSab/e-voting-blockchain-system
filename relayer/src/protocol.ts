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
function list<T>(value: unknown, read: (item: unknown) => T, length?: number): T[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 32 || (length && value.length !== length)) fail('Invalid array length');
  return (value as unknown[]).map(read);
}
const integers = (value: unknown, length?: number) => list(value, uint, length);
const CP_FIELDS = ['a1x', 'a1y', 'a2x', 'a2y', 'c', 'z'];
function cpProof(value: unknown): Record<string, string> {
  const b = object(value); exact(b, CP_FIELDS);
  return Object.fromEntries(CP_FIELDS.map(k => [k, uint(b[k])]));
}
function slotProof(value: unknown) {
  const b = object(value); exact(b, ['b0', 'b1']);
  return { b0: cpProof(b.b0), b1: cpProof(b.b1) };
}
function point(value: unknown): string[] {
  if (!Array.isArray(value) || value.length !== 2) fail('Expected an [x, y] point');
  return (value as unknown[]).map(uint);
}
export function createCommand(value: unknown): Command {
  const b = object(value);
  exact(b, ['ipfsCid', 'metadataHash', 'pkx', 'pky', 'registrationStartTime', 'registrationEndTime', 'startTime', 'endTime', 'candidatesCount', 'registrar']);
  const times = [b.registrationStartTime, b.registrationEndTime, b.startTime, b.endTime].map(uint);
  const [rs, re, vs, ve] = times.map(BigInt) as [bigint,bigint,bigint,bigint];
  if (!(rs < re && re <= vs && vs < ve)) fail('Invalid election windows');
  const count = uint(b.candidatesCount);
  if (BigInt(count) < 2n || BigInt(count) > 32n) fail('Candidates must be between 2 and 32');
  return { kind: 'create', args: [text(b.ipfsCid), hex32(b.metadataHash), uint(b.pkx), uint(b.pky), ...times, count, address(b.registrar)] };
}
export function registerCommand(target: string, value: unknown): Command {
  const b = object(value); exact(b, ['identityCommitment']);
  return { kind: 'register', address: address(target), args: [uint(b.identityCommitment)] };
}
// Anyone may publish: only the key holder can make proofs the contract accepts.
export function tallyCommand(value: unknown): Command {
  const b = object(value); exact(b, ['electionAddress', 'tallies', 'shares', 'decryptionProofs', 'bundleCid', 'bundleHash']);
  const tallies = integers(b.tallies);
  const args = [tallies, list(b.shares, point, tallies.length), list(b.decryptionProofs, cpProof, tallies.length), text(b.bundleCid), hex32(b.bundleHash)];
  return { kind: 'tally', address: address(b.electionAddress), args };
}
export function voteCommand(value: unknown): Command {
  const b = object(value); exact(b, ['electionAddress', 'c1x', 'c1y', 'c2x', 'c2y', 'slotProofs', 'sumProof', 'semaphoreProof']);
  const c1x = integers(b.c1x);
  const p = object(b.semaphoreProof);
  exact(p, ['merkleTreeDepth', 'merkleTreeRoot', 'nullifier', 'message', 'scope', 'points']);
  const depth = uint(p.merkleTreeDepth);
  if (BigInt(depth) < 1n || BigInt(depth) > 32n) fail('Invalid Merkle depth');
  const proof = { merkleTreeDepth: depth, merkleTreeRoot: uint(p.merkleTreeRoot), nullifier: uint(p.nullifier), message: uint(p.message), scope: uint(p.scope), points: integers(p.points, 8) };
  const n = c1x.length;
  const args = [c1x, integers(b.c1y, n), integers(b.c2x, n), integers(b.c2y, n), list(b.slotProofs, slotProof, n), cpProof(b.sumProof), proof];
  return { kind: 'vote', address: address(b.electionAddress), args };
}
export function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export function key(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(value)) fail('Supply an Idempotency-Key (8–128 letters, digits, underscores or dashes)');
  return value as string;
}
