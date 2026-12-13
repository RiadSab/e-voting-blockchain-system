import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { countBallots, getTally } from "../api/chain";
import type { Election } from "../api/types";
import { formatDate, phaseAt } from "../lib/phase";
import { useElection } from "../lib/queries";
import { useNow } from "../lib/useNow";
import { LoadError, Loading, Notice } from "../ui/Feedback";

const ballots = (count: number | bigint) => `${count} ballot${count == 1 ? "" : "s"}`;

function Counts({ election, counts }: { election: Election; counts: bigint[] }) {
  const total = counts.reduce((sum, count) => sum + count, 0n);
  const highest = counts.reduce((max, count) => (count > max ? count : max), 0n);
  const percent = (count: bigint) => (total === 0n ? 0 : Math.round((Number(count) / Number(total)) * 1000) / 10);

  return (
    <>
      <ul className="bars fill">
        {election.candidates.map((candidate, slot) => (
          <li key={candidate.id} data-leading={highest > 0n && counts[slot] === highest}>
            <div className="bar-head">
              <span>
                {candidate.firstName} {candidate.lastName}
              </span>
              <span>
                {ballots(counts[slot])}, {percent(counts[slot])}%
              </span>
            </div>
            <div className="bar">
              <span style={{ width: `${percent(counts[slot])}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <p>{ballots(total)} counted.</p>
    </>
  );
}

function Outcome({ election }: { election: Election }) {
  const phase = phaseAt(election, useNow());
  const tally = useQuery({ queryKey: ["tally", election.id], queryFn: () => getTally(election), refetchInterval: 10_000 });
  const received = useQuery({
    queryKey: ["ballots", election.id],
    queryFn: () => countBallots(election),
    refetchInterval: 10_000,
  });

  if (tally.error) return <LoadError error={new Error("The results could not be read from the chain.")} retry={tally.refetch} />;
  if (tally.data === undefined) return <Loading what="results" />;
  if (tally.data)
    return (
      <section className="stack">
        <p>Published {formatDate(tally.data.publishedAt)}. Read directly from the election contract.</p>
        <Counts election={election} counts={tally.data.counts} />
        <Link className="button ghost" to={`/verify/${election.contractAddress}`}>
          Verify this election yourself
        </Link>
      </section>
    );

  return (
    <section className="stack">
      <Notice>
        {phase === "closed"
          ? "Voting is closed. The tally operator has not published the count yet."
          : "The count is published after voting closes."}
      </Notice>
      {received.data !== undefined && <p className="lead">{ballots(received.data)} received so far.</p>}
      {received.error && <p>The number of ballots could not be read from the chain.</p>}
    </section>
  );
}

export function ResultsPage() {
  const { data: election, error, refetch } = useElection();
  if (error) return <div className="page narrow"><LoadError error={error} retry={refetch} /></div>;
  if (!election) return <div className="page narrow"><Loading what="the election" /></div>;

  return (
    <div className="page narrow">
      <header className="stack">
        <Link to={`/elections/${election.id}`}>{election.title}</Link>
        <h1>Results</h1>
      </header>
      <Outcome election={election} />
    </div>
  );
}
