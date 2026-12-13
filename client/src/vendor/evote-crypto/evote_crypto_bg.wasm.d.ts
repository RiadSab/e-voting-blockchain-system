/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const ballot_digest: (a: number, b: number, c: number, d: number) => [number, number, number, number];
export const ballot_problem: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
export const ballot_to_abi: (a: number, b: number) => [number, number, number, number];
export const encrypt_ballot: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
export const fold_ballots: (a: number, b: number, c: number) => [number, number, number, number];
export const spec: () => [number, number];
export const start: () => void;
export const tally_problem: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
export const verify_ballot: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
export const __wbindgen_exn_store: (a: number) => void;
export const __externref_table_alloc: () => number;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __externref_table_dealloc: (a: number) => void;
export const __wbindgen_start: () => void;
