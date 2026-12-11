import { config } from "../config";
import { postJson, request } from "./http";
import type { OperationState } from "./types";

export interface VotePayload {
  electionAddress: string;
  c1x: string[];
  c1y: string[];
  c2x: string[];
  c2y: string[];
  semaphoreProof: {
    merkleTreeDepth: string;
    merkleTreeRoot: string;
    nullifier: string;
    message: string;
    scope: string;
    points: string[];
  };
}

export interface VoteOperation {
  operationId: string;
  state: OperationState;
  txHash?: string;
  error?: { code: string; message: string };
}

const base = `${config.relayerUrl}/api/relay/votes`;

export const submitVote = (payload: VotePayload) => postJson<VoteOperation>(base, payload);
export const getVote = (operationId: string) => request<VoteOperation>(`${base}/${operationId}`);
