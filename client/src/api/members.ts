import { config } from "../config";
import { request } from "./http";
import type { Election } from "./types";

export interface Membership {
  root: string;
  members: string[];
}

// Always the whole list. Asking for one voter would reveal who is voting.
export const getMembers = (election: Election) =>
  request<Membership>(
    `${config.merkleUrl}/api/groups/${election.semaphoreAddress}/${election.semaphoreGroupId}/members`,
  );
