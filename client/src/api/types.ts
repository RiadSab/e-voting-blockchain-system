export interface Candidate {
  id: string;
  firstName: string;
  lastName: string;
  partyName: string;
  slot: number | null;
  electionId: string | null;
}

// Times are Unix seconds. Chain numbers stay strings.
export interface Election {
  id: string;
  title: string;
  description: string;
  chainId: string;
  onChainId: string;
  contractAddress: `0x${string}`;
  semaphoreAddress: `0x${string}`;
  semaphoreGroupId: string;
  publicKeyX: string;
  publicKeyY: string;
  metadataCid: string;
  metadataHash: string;
  registrationStart: number;
  registrationEnd: number;
  votingStart: number;
  votingEnd: number;
  minimumAge: number;
  candidates: Candidate[];
}

export type OperationState = "queued" | "prepared" | "submitted" | "confirmed" | "failed";

export const isSettled = (state: OperationState) => state === "confirmed" || state === "failed";
