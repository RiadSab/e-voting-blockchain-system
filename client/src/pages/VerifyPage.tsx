import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { isAddress, isHash, type Address } from "viem";
import { config } from "../config";
import type { Check, Status, Verification } from "../verify/checks";
import type { PublicRecord } from "../verify/record";
import { runVerification } from "../verify/runVerification";
import { Notice } from "../ui/Feedback";

const MARK: Record<Status, string> = { ok: "✓", fail: "✗", warn: "!", skip: "–" };

interface Description {
  title?: string;
  candidates?: { slot: number; name: string }[];
}

function describe(record: PublicRecord): Description {
  try {
    return record.metadata.file ? JSON.parse(new TextDecoder().decode(record.metadata.file)) : {};
  } catch {
    return {};
  }
}

function Summary({ checks }: { checks: Check[] }) {
  const failed = checks.filter((c) => c.status === "fail").length;
  const warned = checks.filter((c) => c.status === "warn").length;
  if (failed) return <Notice tone="danger">{failed} of {checks.length} checks failed. Do not trust this result.</Notice>;
  if (warned) return <Notice tone="warning">No check failed, but {warned} could not run. See below.</Notice>;
  return <Notice tone="success">Every check that could run passed.</Notice>;
}

function Receipt({ record, verification }: { record: PublicRecord; verification: Verification }) {
  const [answer, setAnswer] = useState<{ tone: "success" | "danger"; text: string }>();

  if (record.historyWarning) return <Notice tone="warning">Receipt checks need the complete vote history from the chain.</Notice>;

  function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hash = String(new FormData(event.currentTarget).get("receipt")).trim().toLowerCase();
    if (!isHash(hash)) return setAnswer({ tone: "danger", text: "A receipt is a 0x… transaction hash of 66 characters." });
    const ballot = record.ballots.find((b) => b.txHash.toLowerCase() === hash);
    if (!ballot) return setAnswer({ tone: "danger", text: "No ballot of this election has this receipt." });
    if (verification.invalidBallots.includes(ballot.txHash)) return setAnswer({ tone: "danger", text: "This ballot was found, but its proofs are invalid." });
    setAnswer({ tone: "success", text: "Your ballot was found on chain, and its proofs are valid." });
  }

  return (
    <form className="form" onSubmit={check}>
      <h2>Check your own ballot</h2>
      <div className="field">
        <label htmlFor="receipt">Your receipt</label>
        <input id="receipt" name="receipt" placeholder="0x…" autoComplete="off" spellCheck={false} required />
        <small>The transaction shown after you voted. It is checked in this page only.</small>
      </div>
      {answer && <Notice tone={answer.tone}>{answer.text}</Notice>}
      <div>
        <button className="button ghost">Check</button>
      </div>
    </form>
  );
}

function Report({ record, verification }: { record: PublicRecord; verification: Verification }) {
  const { title, candidates } = describe(record);
  const counts = record.result?.json?.counts;
  const download = () => {
    const report = {
      election: record.address,
      chainId: record.chainId,
      checkedAt: new Date().toISOString(),
      checks: verification.checks,
      counts,
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    link.download = `election-${record.address}-check.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <>
      <section className="stack">
        {title && <h2>{title}</h2>}
        <Summary checks={verification.checks} />
        <ol className="checks fill">
          {verification.checks.map((check) => (
            <li key={check.id} data-status={check.status}>
              <span className="mark" aria-hidden="true">{MARK[check.status]}</span>
              <div>
                <strong>{check.label}</strong>
                <span className="visually-hidden">: {check.status}. </span>
                <p>{check.detail}</p>
              </div>
            </li>
          ))}
        </ol>
        {record.result && (
          <dl className="facts">
            {record.result.txHash && <>
              <dt>Published in</dt>
              <dd><code>{record.result.txHash}</code></dd>
            </>}
            <dt>Audit file</dt>
            <dd>
              <a href={`${config.ipfsGateway}/${record.result.cid}`}>
                <code>{record.result.cid}</code>
              </a>
            </dd>
          </dl>
        )}
        {counts && (
          <dl className="facts">
            {counts.map((count, slot) => (
              <div key={slot} style={{ display: "contents" }}>
                <dt>{candidates?.find((c) => c.slot === slot)?.name ?? `Candidate ${slot + 1}`}</dt>
                <dd>{count}</dd>
              </div>
            ))}
          </dl>
        )}
        <button className="button ghost" onClick={download}>
          Download the report
        </button>
      </section>
      <Receipt record={record} verification={verification} />
      <section className="stack">
        <h2>What this cannot prove</h2>
        <ul className="small">
          <li>That every registered voter had the right to vote. Admission is decided by the organiser.</li>
          <li>That nobody decrypted a single ballot in private. Whoever holds the election key could.</li>
          <li>That a voter was free to choose. Someone could watch them vote or demand their passphrase.</li>
        </ul>
      </section>
    </>
  );
}

function Verifier({ address }: { address: Address }) {
  const [step, setStep] = useState("Starting");
  const [ballots, setBallots] = useState<{ done: number; total: number }>();
  const [done, setDone] = useState<{ record: PublicRecord; verification: Verification }>();
  const [error, setError] = useState("");

  useEffect(
    () =>
      runVerification(address, (message) => {
        if ("step" in message) setStep(message.step);
        else if ("ballots" in message) setBallots(message.ballots);
        else if ("error" in message) setError(message.error);
        else setDone(message);
      }),
    [address],
  );

  if (error) return <Notice tone="danger">{error}</Notice>;
  if (done) return <Report {...done} />;
  return (
    <p role="status" aria-live="polite">
      {step}
      {ballots && ` (${ballots.done} / ${ballots.total})`}…
    </p>
  );
}

export function VerifyPage() {
  const { address } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState("");

  function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("address")).trim();
    if (!isAddress(value)) return setError("Enter an election contract address: 0x followed by 40 characters.");
    navigate(`/verify/${value}`);
  }

  return (
    <div className="page narrow">
      <header className="stack">
        <h1>Check an election</h1>
        <p>
          This page re-checks every ballot and the result in your browser, using only the blockchain and IPFS. The
          organiser's server is not involved.
        </p>
      </header>
      {address && isAddress(address) ? (
        <>
          <dl className="facts">
            <dt>Contract</dt>
            <dd>
              <code>{address}</code>
            </dd>
            <dt>Read from</dt>
            <dd>
              <code>{config.rpcUrl}</code> and <code>{config.ipfsGateway}</code>
            </dd>
          </dl>
          <Verifier key={address} address={address} />
        </>
      ) : (
        <form className="form" onSubmit={open}>
          <div className="field">
            <label htmlFor="address">Election contract address</label>
            <input id="address" name="address" placeholder="0x…" autoComplete="off" spellCheck={false} required />
          </div>
          {error && <Notice tone="danger">{error}</Notice>}
          <div>
            <button className="button">Check this election</button>
          </div>
        </form>
      )}
    </div>
  );
}
