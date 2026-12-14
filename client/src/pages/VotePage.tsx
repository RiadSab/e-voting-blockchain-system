import { useState, type FormEvent } from "react";
import { getVote, submitVote } from "../api/relay";
import type { Election } from "../api/types";
import type { VoteStep } from "../crypto/buildVote";
import { toWords, WORD_COUNT } from "../crypto/passphrase";
import { prepareVote } from "../crypto/prepareVote";
import { nextChange, phaseAt } from "../lib/phase";
import { useElection } from "../lib/queries";
import { useNow } from "../lib/useNow";
import { waitFor } from "../lib/waitFor";
import { LoadError, Loading, Notice } from "../ui/Feedback";

type Step = VoteStep | "record";

const STEPS: [Step, string][] = [
  ["members", "Checking the voter list"],
  ["encrypt", "Encrypting your ballot"],
  ["prove", "Proving you are on the list"],
  ["record", "Recording the ballot"],
];

const REFUSED: Record<string, string> = {
  ALREADY_VOTED: "A ballot was already cast with this passphrase. Each passphrase votes once.",
  IDEMPOTENCY_CONFLICT: "A ballot was already cast with this passphrase. Each passphrase votes once.",
  NOT_MEMBER: "This passphrase is not on the voter list of this election.",
  INVALID_BALLOT_PROOF: "The ballot failed its checks and was not recorded. Reload the page and try again.",
  VOTING_CLOSED: "Voting is closed.",
  RATE_LIMITED: "Too many attempts. Wait a minute and try again.",
};

async function cast(election: Election, slot: number, passphrase: string, onStep: (step: Step) => void) {
  const payload = await prepareVote({ election, slot, passphrase }, onStep);
  onStep("record");
  const { operationId } = await submitVote(payload).catch((error) => {
    throw new Error(REFUSED[error.code] ?? error.message);
  });
  const result = await waitFor(() => getVote(operationId));
  if (result.state === "failed")
    throw new Error(REFUSED[result.error?.code ?? ""] ?? `The ballot was refused: ${result.error?.message}.`);
  return result.txHash!;
}

function Progress({ current }: { current: Step }) {
  const active = STEPS.findIndex(([step]) => step === current);
  return (
    <section className="stack" aria-live="polite">
      <h2>Casting your ballot</h2>
      <p>Keep this page open. It usually takes less than a minute.</p>
      <ol className="progress">
        {STEPS.map(([step, label], i) => (
          <li key={step} data-state={i < active ? "done" : i === active ? "active" : "todo"}>
            {label}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Receipt({ election, txHash }: { election: Election; txHash: string }) {
  return (
    <section className="stack">
      <Notice tone="success">Your ballot is recorded.</Notice>
      <p>This receipt shows that a ballot was accepted. It does not show who you voted for.</p>
      <dl className="facts receipt">
        <dt>Transaction</dt>
        <dd>
          <code>{txHash}</code>
        </dd>
      </dl>
      <a href={`/elections/${election.id}/results`}>See ballots received</a>
    </section>
  );
}

function Ballot({ election }: { election: Election }) {
  const now = useNow();
  const [step, setStep] = useState<Step>();
  const [error, setError] = useState("");
  const [txHash, setTxHash] = useState("");

  if (txHash) return <Receipt election={election} txHash={txHash} />;
  if (!step && phaseAt(election, now) !== "voting")
    return <Notice tone="warning">Voting is not open. {nextChange(election, now)}.</Notice>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const passphrase = String(form.get("passphrase"));
    if (toWords(passphrase).length !== WORD_COUNT) {
      setError(`Enter all ${WORD_COUNT} words of your passphrase, separated by spaces.`);
      return;
    }
    setError("");
    setStep("members");
    try {
      setTxHash(await cast(election, Number(form.get("slot")), passphrase, setStep));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setStep(undefined);
    }
  }

  // The form stays mounted so a failed attempt keeps what was typed.
  return (
    <>
      {step && <Progress current={step} />}
      <form className="form" onSubmit={submit} hidden={Boolean(step)}>
        <fieldset className="ballot-choices">
          <legend>Choose one candidate</legend>
          {election.candidates.map((candidate, slot) => (
            <label className="choice" key={candidate.id}>
              <input type="radio" name="slot" value={slot} required />
              <span>
                {candidate.firstName} {candidate.lastName}
                {candidate.partyName && <span>{candidate.partyName}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor="passphrase">Your 12-word passphrase</label>
          <textarea id="passphrase" name="passphrase" rows={3} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
          <small>From your registration. It stays in this browser.</small>
        </div>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="stack">
          <button className="button">Cast ballot</button>
          <small>You cannot change your vote afterwards.</small>
        </div>
      </form>
    </>
  );
}

export function VotePage() {
  const { data: election, error, refetch } = useElection();
  if (error) return <div className="page narrow"><LoadError error={error} retry={refetch} /></div>;
  if (!election) return <div className="page narrow"><Loading what="the election" /></div>;

  return (
    <div className="page narrow">
      <header className="stack">
        <a href={`/elections/${election.id}`}>{election.title}</a>
        <h1>Cast your ballot</h1>
      </header>
      <Ballot election={election} />
    </div>
  );
}
