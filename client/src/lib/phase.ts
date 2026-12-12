import type { Election } from "../api/types";

export type Phase = "upcoming" | "registration" | "waiting" | "voting" | "closed";

export const PHASE_LABEL: Record<Phase, string> = {
  upcoming: "Upcoming",
  registration: "Registration open",
  waiting: "Voting opens soon",
  voting: "Voting open",
  closed: "Voting closed",
};

type Windows = Pick<Election, "registrationStart" | "registrationEnd" | "votingStart" | "votingEnd">;

// Same limits as the contract: both ends of each window are included.
export function phaseAt(election: Windows, now: number): Phase {
  if (now < election.registrationStart) return "upcoming";
  if (now <= election.registrationEnd) return "registration";
  if (now < election.votingStart) return "waiting";
  if (now <= election.votingEnd) return "voting";
  return "closed";
}

export function nextChange(election: Windows, now: number): string {
  const at = (label: string, time: number) => `${label} ${formatDate(time)}`;
  switch (phaseAt(election, now)) {
    case "upcoming":
      return at("Registration opens", election.registrationStart);
    case "registration":
      return at("Registration closes", election.registrationEnd);
    case "waiting":
      return at("Voting opens", election.votingStart);
    case "voting":
      return at("Voting closes", election.votingEnd);
    case "closed":
      return at("Voting closed", election.votingEnd);
  }
}

export const formatDate = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export const formatDay = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, { dateStyle: "long" });
