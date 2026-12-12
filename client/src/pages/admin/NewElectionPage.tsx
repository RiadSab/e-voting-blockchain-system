import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createElection, getCandidates, getTransaction, type NewElection } from "../../api/server";
import type { Candidate } from "../../api/types";
import { parsePublicKey } from "../../crypto/publicKey";
import { waitFor } from "../../lib/waitFor";
import { LoadError, Loading, Notice } from "../../ui/Feedback";

const DAY = 24 * 60 * 60 * 1000;

// datetime-local inputs expect local time without a zone.
const toInput = (time: number) =>
  new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const toSeconds = (value: string) => Math.floor(new Date(value).getTime() / 1000);

const DATES = [
  ["registrationStart", "Registration opens", 0],
  ["registrationEnd", "Registration closes", DAY],
  ["votingStart", "Voting opens", DAY],
  ["votingEnd", "Voting closes", 2 * DAY],
] as const;

const fullName = (c: Candidate) => `${c.firstName} ${c.lastName}`;

function Slots({ candidates, chosen, onChange }: {
  candidates: Candidate[];
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const free = candidates.filter((c) => !c.electionId && !chosen.includes(c.id));
  const moveUp = (i: number) => onChange([...chosen.slice(0, i - 1), chosen[i], chosen[i - 1], ...chosen.slice(i + 1)]);

  return (
    <fieldset>
      <legend>Candidates, in ballot order</legend>
      {chosen.length > 0 && (
        <ol className="list">
          {chosen.map((id, i) => (
            <li className="item" key={id}>
              <span className="slot">{i + 1}</span>
              <span className="item-main">{fullName(byId.get(id)!)}</span>
              {i > 0 && (
                <button className="button ghost compact" type="button" onClick={() => moveUp(i)}>
                  Move up
                </button>
              )}
              <button
                className="button ghost compact"
                type="button"
                onClick={() => onChange(chosen.filter((other) => other !== id))}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}
      {free.length > 0 && (
        <div className="row">
          {free.map((c) => (
            <button className="button ghost compact" type="button" key={c.id} onClick={() => onChange([...chosen, c.id])}>
              Add {fullName(c)}
            </button>
          ))}
        </div>
      )}
      {free.length + chosen.length < 2 && (
        <p>
          An election needs two available candidates. <Link to="/admin">Add candidates</Link>
        </p>
      )}
    </fieldset>
  );
}

function readForm(form: FormData, candidateIds: string[]): NewElection {
  const text = (name: string) => String(form.get(name)).trim();
  const [registrationStart, registrationEnd, votingStart, votingEnd] = DATES.map(([name]) => toSeconds(text(name)));
  if (candidateIds.length < 2) throw new Error("Choose at least two candidates.");
  if (!(registrationStart < registrationEnd && registrationEnd <= votingStart && votingStart < votingEnd))
    throw new Error("Put the dates in order: registration opens, closes, then voting opens, closes.");
  const { x, y } = parsePublicKey(text("publicKey"));
  const minimumAge = Number(text("minimumAge"));
  if (!Number.isInteger(minimumAge) || minimumAge < 0 || minimumAge > 120) throw new Error("Enter a minimum age between 0 and 120.");
  return {
    title: text("title"),
    description: text("description"),
    publicKeyX: x,
    publicKeyY: y,
    ...{ registrationStart, registrationEnd, votingStart, votingEnd },
    candidateIds,
    minimumAge,
  };
}

export function NewElectionPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: candidates, error, refetch } = useQuery({ queryKey: ["candidates"], queryFn: getCandidates });
  const [chosen, setChosen] = useState<string[]>([]);
  const [formError, setFormError] = useState("");
  const [openedAt] = useState(Date.now);
  // Same content, same key: a retry can never create a second election.
  const attempt = useRef({ content: "", key: "" });

  const publish = useMutation({
    mutationFn: async (election: NewElection) => {
      const content = JSON.stringify(election);
      if (attempt.current.content !== content) attempt.current = { content, key: crypto.randomUUID() };
      const { operationId } = await createElection(election, attempt.current.key);
      const result = await waitFor(() => getTransaction(operationId));
      if (result.state === "failed") {
        attempt.current = { content: "", key: "" };
        throw new Error(`The chain refused the election: ${result.errorMessage ?? "unknown reason"}.`);
      }
      return result.resourceId;
    },
    onSuccess: async (id) => {
      await queryClient.invalidateQueries();
      navigate(`/elections/${id}`);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      setFormError("");
      publish.mutate(readForm(new FormData(event.currentTarget), chosen));
    } catch (cause) {
      setFormError((cause as Error).message);
    }
  }

  if (error) return <div className="page"><LoadError error={error} retry={refetch} /></div>;
  if (!candidates) return <div className="page"><Loading what="candidates" /></div>;
  const problem = formError || publish.error?.message;

  return (
    <div className="page narrow">
      <header className="stack">
        <Link to="/admin">Administration</Link>
        <h1>New election</h1>
        <p>Nothing can be changed after publishing, so check every field.</p>
      </header>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="title">Title</label>
          <input id="title" name="title" maxLength={200} required />
        </div>
        <div className="field">
          <label htmlFor="description">Description (optional)</label>
          <textarea id="description" name="description" maxLength={2000} rows={3} />
        </div>
        <Slots candidates={candidates} chosen={chosen} onChange={setChosen} />
        <div className="form-grid">
          {DATES.map(([name, label, offset]) => (
            <div className="field" key={name}>
              <label htmlFor={name}>{label}</label>
              <input id={name} name={name} type="datetime-local" defaultValue={toInput(openedAt + offset)} required />
            </div>
          ))}
        </div>
        <div className="field">
          <label htmlFor="minimumAge">Minimum age</label>
          <input id="minimumAge" name="minimumAge" type="number" min={0} max={120} defaultValue={18} required />
          <small>Checked on the voter's ID card, at the date voting opens.</small>
        </div>
        <div className="field">
          <label htmlFor="publicKey">Election public key</label>
          <textarea id="publicKey" name="publicKey" rows={3} spellCheck={false} placeholder={"x: 0x…\ny: 0x…"} required />
          <small>
            Run <code>tally-cli keygen</code> offline and paste the x and y lines. Never paste the key file.
          </small>
        </div>
        {problem && <Notice tone="danger">{problem}</Notice>}
        <div className="row">
          <button className="button" disabled={publish.isPending}>
            {publish.isPending ? "Publishing…" : "Publish election"}
          </button>
          {publish.isPending && <span role="status">Waiting for the chain. This takes a few seconds.</span>}
        </div>
      </form>
    </div>
  );
}
