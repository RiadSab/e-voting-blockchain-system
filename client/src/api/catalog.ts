import { config } from "../config";
import { request } from "./http";
import type { Election } from "./types";

const base = `${config.serverUrl}/api/public/elections`;

export const getElections = () => request<Election[]>(base);
export const getElection = (id: string) => request<Election>(`${base}/${encodeURIComponent(id)}`);
