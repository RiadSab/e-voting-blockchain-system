/* tslint:disable */
/* eslint-disable */

/**
 * The Semaphore `message` for this ballot:
 * `uint256(keccak256(abi.encode(electionId, c1x[], c1y[], c2x[], c2y[]))) >> 8`,
 * returned as a 32-byte 0x-hex string (convert with `BigInt(hex)` in JS and
 * pass as the `message` to `generateProof`).
 */
export function ballot_digest(ctx_json: string, ballot_json: string): string;

/**
 * Why a ballot is invalid, naming the failing slot, or `None` when it is valid.
 */
export function ballot_problem(ctx_json: string, ballot_json: string, pk_hex: string): string | undefined;

/**
 * Re-shape a ballot JSON into the contract-ABI view (`submitVote` arguments).
 */
export function ballot_to_abi(ballot_json: string): string;

/**
 * Build a one-hot ballot for `choice`. `pk_hex` is the election public key as
 * a single 64-byte hex string (`0x` + x ‖ y). Returns the ballot JSON
 * (spec §6.3). Randomness: browser CSPRNG.
 */
export function encrypt_ballot(ctx_json: string, choice: number, pk_hex: string): string;

/**
 * Adds the ballots slot by slot: the encrypted total per candidate, as a JSON array of ciphertexts.
 */
export function fold_ballots(num_candidates: number, ballots_json: string): string;

/**
 * Library / protocol identification, as JSON.
 */
export function spec(): string;

export function start(): void;

/**
 * Why a published result does not follow from the encrypted totals, or `None` when it does.
 */
export function tally_problem(ctx_json: string, pk_hex: string, totals_json: string, result_json: string): string | undefined;

/**
 * Verify a ballot JSON completely (shape, every 0/1 OR-proof, sum-to-1).
 * `Ok(false)` = well-formed but proofs fail; `Err` = malformed input.
 */
export function verify_ballot(ctx_json: string, ballot_json: string, pk_hex: string): boolean;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly ballot_digest: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly ballot_problem: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly ballot_to_abi: (a: number, b: number) => [number, number, number, number];
    readonly encrypt_ballot: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly fold_ballots: (a: number, b: number, c: number) => [number, number, number, number];
    readonly spec: () => [number, number];
    readonly start: () => void;
    readonly tally_problem: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
    readonly verify_ballot: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
