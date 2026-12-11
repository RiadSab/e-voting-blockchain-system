import { Link } from "react-router-dom";
import type { Election } from "../api/types";
import { nextChange, PHASE_LABEL, phaseAt, type Phase } from "../lib/phase";

export const PhasePill = ({ phase }: { phase: Phase }) => (
  <span className="pill" data-phase={phase}>
    {PHASE_LABEL[phase]}
  </span>
);

export function ElectionList({ elections, now }: { elections: Election[]; now: number }) {
  return (
    <ul className="list">
      {elections.map((election) => (
        <li key={election.id}>
          <Link className="election-row" to={`/elections/${election.id}`}>
            <div>
              <h3>{election.title}</h3>
              <span className="small">
                {election.candidates.length} candidates. {nextChange(election, now)}
              </span>
            </div>
            <PhasePill phase={phaseAt(election, now)} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
