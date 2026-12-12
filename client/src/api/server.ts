import { getToken } from "../auth/keycloak";
import { config } from "../config";
import { ApiError, postJson, request } from "./http";
import type { Candidate, OperationState } from "./types";

export interface Operation {
  operationId: string;
  resourceId: string;
  state: OperationState;
  transactionHash: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export interface NewElection {
  title: string;
  description: string;
  publicKeyX: string;
  publicKeyY: string;
  registrationStart: number;
  registrationEnd: number;
  votingStart: number;
  votingEnd: number;
  candidateIds: string[];
  minimumAge: number;
}

const authorize = async () => ({ Authorization: `Bearer ${await getToken()}` });
const get = async <T>(path: string) => request<T>(config.serverUrl + path, { headers: await authorize() });
const post = async <T>(path: string, body: unknown, headers = {}) =>
  postJson<T>(config.serverUrl + path, body, { ...(await authorize()), ...headers });

export const getCandidates = () => get<Candidate[]>("/api/admin/candidates");
export type NewCandidate = Pick<Candidate, "firstName" | "lastName" | "partyName">;

export const addCandidate = (candidate: NewCandidate, idempotencyKey: string) =>
  post<Candidate>("/api/admin/candidates", candidate, { "Idempotency-Key": idempotencyKey });

export const createElection = (election: NewElection, idempotencyKey: string) =>
  post<Operation>("/api/admin/elections", election, { "Idempotency-Key": idempotencyKey });
export const getTransaction = (id: string) => get<Operation>(`/api/admin/transactions/${id}`);

// What the card's chip gives: holder data signed by the issuing authority.
export interface IdCard {
  format: string;
  dg1: string;
  signature: string;
}

const registration = (electionId: string) => `/api/voter/elections/${electionId}/registration`;

export const checkCard = (electionId: string, card: IdCard) =>
  post<{ givenNames: string; surname: string }>(`${registration(electionId)}/card`, card);

// The commitment and the card. The passphrase stays in the browser.
export const register = (electionId: string, identityCommitment: string, card: IdCard) =>
  post<Operation>(registration(electionId), { identityCommitment, card });

export const getRegistration = (electionId: string) =>
  get<Operation>(registration(electionId)).catch((error) => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });
