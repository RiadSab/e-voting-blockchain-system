import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { addCandidate, getCandidates, type NewCandidate } from "../../api/server";
import { forgetRequestKey, requestKey } from "../../lib/requestKey";
import { useElections } from "../../lib/queries";
import { useNow } from "../../lib/useNow";
import { ElectionList } from "../../ui/ElectionParts";
import { LoadError, Loading, Notice } from "../../ui/Feedback";

function Candidates() {
  const queryClient = useQueryClient();
  const { data: candidates, error, refetch } = useQuery({ queryKey: ["candidates"], queryFn: getCandidates });
  const add = useMutation({
    mutationFn: (candidate: NewCandidate) => addCandidate(candidate, requestKey("candidate", candidate)),
    onSuccess: () => {
      forgetRequestKey("candidate");
      return queryClient.invalidateQueries({ queryKey: ["candidates"] });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = (name: string) => String(new FormData(form).get(name));
    add.mutate(
      { firstName: value("firstName"), lastName: value("lastName"), partyName: value("partyName") },
      { onSuccess: () => form.reset() },
    );
  }

  return (
    <section className="stack">
      <h2>Candidates</h2>
      <form className="form fill" onSubmit={submit}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="firstName">First name</label>
            <input id="firstName" name="firstName" maxLength={100} required />
          </div>
          <div className="field">
            <label htmlFor="lastName">Last name</label>
            <input id="lastName" name="lastName" maxLength={100} required />
          </div>
          <div className="field">
            <label htmlFor="partyName">Party (optional)</label>
            <input id="partyName" name="partyName" maxLength={100} />
          </div>
        </div>
        {add.error && <Notice tone="danger">{add.error.message}</Notice>}
        <div>
          <button className="button ghost" disabled={add.isPending}>
            {add.isPending ? "Adding…" : "Add candidate"}
          </button>
        </div>
      </form>
      {error ? (
        <LoadError error={error} retry={refetch} />
      ) : !candidates ? (
        <Loading what="candidates" />
      ) : candidates.length === 0 ? (
        <p>Add at least two candidates, then create an election.</p>
      ) : (
        <ul className="list fill">
          {candidates.map((candidate) => (
            <li className="item" key={candidate.id}>
              <div className="item-main">
                {candidate.firstName} {candidate.lastName}
                {candidate.partyName && <span>{candidate.partyName}</span>}
              </div>
              <span className="small">{candidate.electionId ? "In an election" : "Available"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AdminPage() {
  const { data: elections, error, refetch } = useElections();
  const now = useNow();
  return (
    <div className="page">
      <h1>Administration</h1>
      <section className="stack">
        <h2>Elections</h2>
        <Link className="button" to="/admin/elections/new">
          New election
        </Link>
        {error ? (
          <LoadError error={error} retry={refetch} />
        ) : !elections ? (
          <Loading what="elections" />
        ) : elections.length === 0 ? (
          <p>No election yet.</p>
        ) : (
          <div className="fill">
            <ElectionList elections={elections} now={now} />
          </div>
        )}
      </section>
      <Candidates />
    </div>
  );
}
