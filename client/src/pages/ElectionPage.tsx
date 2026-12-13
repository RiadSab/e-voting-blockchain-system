import { Link } from "react-router-dom";
import { useAuth } from "../auth/auth";
import type { Election } from "../api/types";
import { config } from "../config";
import { formatDate, formatDay, nextChange, phaseAt, type Phase } from "../lib/phase";
import { useElection } from "../lib/queries";
import { useNow } from "../lib/useNow";
import { PhasePill } from "../ui/ElectionParts";
import { LoadError, Loading } from "../ui/Feedback";

const ACTION_TEXT: Record<Phase, string> = {
  upcoming: "Registration has not opened yet.",
  registration: "Register now to be able to vote. You will get a passphrase to keep until voting opens.",
  waiting: "The voter list is final. Keep your passphrase ready.",
  voting: "You need the passphrase from your registration. No account is used to vote.",
  closed: "No more ballots are accepted.",
};

function Action({ election, phase }: { election: Election; phase: Phase }) {
  const path = `/elections/${election.id}`;
  const { status, roles } = useAuth();
  const isOtherAccount = status === "signedIn" && !roles.includes("VOTER");
  return (
    <section className="panel">
      <h2>{nextChange(election, useNow())}</h2>
      <p>{ACTION_TEXT[phase]}</p>
      {phase === "registration" && isOtherAccount && <p className="small">Only voter accounts can register.</p>}
      {phase === "registration" && !isOtherAccount && (
        <Link className="button" to={`${path}/register`}>
          Register to vote
        </Link>
      )}
      {phase === "voting" && (
        // A full page load drops any login token from memory.
        <Link className="button" to={`${path}/vote`} reloadDocument>
          Vote
        </Link>
      )}
      {(phase === "voting" || phase === "closed") && (
        <Link className={phase === "closed" ? "button" : undefined} to={`${path}/results`}>
          {phase === "closed" ? "See results" : "See ballots received"}
        </Link>
      )}
    </section>
  );
}

export function ElectionPage() {
  const { data: election, error, refetch } = useElection();
  const now = useNow();
  if (error) return <div className="page"><LoadError error={error} retry={refetch} /></div>;
  if (!election) return <div className="page"><Loading what="the election" /></div>;

  const phase = phaseAt(election, now);
  const dates = [
    ["Registration opens", election.registrationStart],
    ["Registration closes", election.registrationEnd],
    ["Voting opens", election.votingStart],
    ["Voting closes", election.votingEnd],
  ] as const;

  return (
    <div className="page">
      <header className="stack">
        <PhasePill phase={phase} />
        <h1>{election.title}</h1>
        {election.description && <p className="lead">{election.description}</p>}
        <p>
          Open to holders of a valid ID card aged {election.minimumAge} or more on {formatDay(election.votingStart)}.
        </p>
      </header>

      <ol className="timeline">
        {dates.map(([label, time]) => (
          <li key={label} data-done={now >= time}>
            <strong>{label}</strong>
            {formatDate(time)}
          </li>
        ))}
      </ol>

      <Action election={election} phase={phase} />

      <section className="stack">
        <h2>Candidates</h2>
        <ul className="list fill">
          {election.candidates.map((candidate) => (
            <li className="item" key={candidate.id}>
              <div className="item-main">
                {candidate.firstName} {candidate.lastName}
                {candidate.partyName && <span>{candidate.partyName}</span>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="stack">
        <h2>Public record</h2>
        <p>Use these values to check the election yourself.</p>
        <dl className="facts">
          <dt>Contract</dt>
          <dd>
            <code>{election.contractAddress}</code>
          </dd>
          <dt>Chain and election</dt>
          <dd>
            <code>
              {election.chainId} / {election.onChainId}
            </code>
          </dd>
          <dt>Description file</dt>
          <dd>
            <a href={`${config.ipfsGateway}/${election.metadataCid}`}>
              <code>{election.metadataCid}</code>
            </a>
          </dd>
          <dt>File SHA-256</dt>
          <dd>
            <code>{election.metadataHash}</code>
          </dd>
        </dl>
      </section>
    </div>
  );
}
