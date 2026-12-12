import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { getRegistration, register, type IdCard, type Operation } from "../api/server";
import { isSettled, type Election } from "../api/types";
import { createPassphrase, pickPositions, toCommitment, toWords } from "../crypto/passphrase";
import { formatDate, nextChange, phaseAt } from "../lib/phase";
import { useElection } from "../lib/queries";
import { useNow } from "../lib/useNow";
import { LoadError, Loading, Notice } from "../ui/Feedback";
import { CardStep } from "./CardStep";

function Ceremony({ election, onRegistered }: { election: Election; onRegistered: (operation: Operation) => void }) {
  const [card, setCard] = useState<IdCard>();
  const [passphrase] = useState(createPassphrase);
  const [positions] = useState(() => pickPositions(3));
  const [step, setStep] = useState<"write" | "confirm">("write");
  const [written, setWritten] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const words = toWords(passphrase);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const wrong = positions.filter((i) => String(form.get(`word-${i}`)).trim().toLowerCase() !== words[i]);
    if (wrong.length > 0) {
      setError(`Word ${wrong.map((i) => i + 1).join(" and ")} does not match. Check what you wrote down.`);
      return;
    }
    setError("");
    setSending(true);
    try {
      onRegistered(await register(election.id, toCommitment(passphrase), card!));
    } catch (cause) {
      setError((cause as Error).message);
      setSending(false);
    }
  }

  if (!card) return <CardStep electionId={election.id} onAccepted={setCard} />;
  if (step === "write")
    return (
      <section className="stack">
        <h2>2. Write down your passphrase</h2>
        <p>
          These 12 words are your key to vote. They are shown once, never leave this browser and cannot be recovered.
        </p>
        <ol className="words fill" aria-label="Your passphrase">
          {words.map((word, i) => (
            <li key={i}>{word}</li>
          ))}
        </ol>
        <Notice tone="warning">Anyone who has these words can vote in your place. Do not share them.</Notice>
        <label className="check">
          <input type="checkbox" checked={written} onChange={(e) => setWritten(e.target.checked)} />I have written down
          the 12 words in order
        </label>
        <button className="button" disabled={!written} onClick={() => setStep("confirm")}>
          Continue
        </button>
      </section>
    );

  return (
    <form className="form" onSubmit={confirm}>
      <h2>3. Check what you wrote</h2>
      <div className="form-grid">
        {positions.map((i) => (
          <div className="field" key={i}>
            <label htmlFor={`word-${i}`}>Word {i + 1}</label>
            <input id={`word-${i}`} name={`word-${i}`} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
          </div>
        ))}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="row">
        <button className="button" disabled={sending}>
          {sending ? "Registering…" : "Register"}
        </button>
        <button className="button ghost" type="button" disabled={sending} onClick={() => setStep("write")}>
          Show the words again
        </button>
      </div>
    </form>
  );
}

function Status({ election, operation, retry }: { election: Election; operation: Operation; retry: () => void }) {
  if (operation.state === "failed")
    return (
      <section className="stack">
        <Notice tone="danger">The registration did not go through: {operation.errorMessage ?? "unknown reason"}.</Notice>
        <button className="button" onClick={retry}>
          Try again
        </button>
      </section>
    );
  if (operation.state !== "confirmed")
    return <Notice>Adding you to the voter list. This takes a few seconds.</Notice>;
  return (
    <section className="stack">
      <Notice tone="success">You are on the voter list.</Notice>
      <p>
        Voting opens {formatDate(election.votingStart)}. Come back then with your passphrase. You will not need your
        account.
      </p>
      <Link to={`/elections/${election.id}`}>Back to the election</Link>
    </section>
  );
}

function Registration({ election }: { election: Election }) {
  const now = useNow();
  const [retrying, setRetrying] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = ["registration", election.id];
  const { data: operation, error, refetch } = useQuery({
    queryKey,
    queryFn: () => getRegistration(election.id),
    refetchInterval: ({ state: { data } }) => (data && !isSettled(data.state) ? 1500 : false),
  });

  if (error) return <LoadError error={error} retry={refetch} />;
  if (operation === undefined) return <Loading what="your registration" />;
  // After a failure, start over with a new passphrase: the old one never reached the chain.
  if (operation && !retrying) return <Status election={election} operation={operation} retry={() => setRetrying(true)} />;
  if (phaseAt(election, now) !== "registration")
    return <Notice tone="warning">Registration is not open. {nextChange(election, now)}.</Notice>;
  return (
    <Ceremony
      election={election}
      onRegistered={(result) => {
        setRetrying(false);
        queryClient.setQueryData(queryKey, result);
      }}
    />
  );
}

export function RegisterPage() {
  const { data: election, error, refetch } = useElection();
  if (error) return <div className="page narrow"><LoadError error={error} retry={refetch} /></div>;
  if (!election) return <div className="page narrow"><Loading what="the election" /></div>;

  return (
    <div className="page narrow">
      <header className="stack">
        <Link to={`/elections/${election.id}`}>{election.title}</Link>
        <h1>Register to vote</h1>
      </header>
      <Registration election={election} />
    </div>
  );
}
