import { Link } from "react-router-dom";
import { useElections } from "../lib/queries";
import { useNow } from "../lib/useNow";
import { ElectionList } from "../ui/ElectionParts";
import { LoadError, Loading } from "../ui/Feedback";

export function HomePage() {
  const { data: elections, error, refetch } = useElections();
  const now = useNow();

  return (
    <div className="page">
      <section className="hero">
        <div className="stack">
          <h1>Your vote counts. Your name stays out of it.</h1>
          <p className="lead">
            Register with your account, then vote without it. Your browser encrypts the ballot before anything is
            sent.
          </p>
          <Link className="button" to="/elections">
            See elections
          </Link>
        </div>
        <figure className="cipher">
          <figcaption>What everyone else sees of your ballot</figcaption>
          <dl>
            <div>
              <dt>Candidate 1</dt>
              <dd>
                <code>0x17baf8ce…d0a3</code>
              </dd>
            </div>
            <div>
              <dt>Candidate 2</dt>
              <dd>
                <code>0x2b91c07e…44f8</code>
              </dd>
            </div>
            <div>
              <dt>Voter</dt>
              <dd>A registered member</dd>
            </div>
          </dl>
        </figure>
      </section>

      <section className="stack">
        <h2>How it works</h2>
        <ol className="steps fill">
          <li>
            <h3>Register</h3>
            <p>Your browser creates a 12-word passphrase. Only a code derived from it is added to the voter list.</p>
          </li>
          <li>
            <h3>Vote</h3>
            <p>The passphrase proves you are on the list without saying who you are. It works once per election.</p>
          </li>
          <li>
            <h3>Count</h3>
            <p>Encrypted ballots are added together, and only the totals are decrypted by the tally operator.</p>
          </li>
        </ol>
      </section>

      <section className="stack">
        <h2>Latest elections</h2>
        {error ? (
          <LoadError error={error} retry={refetch} />
        ) : !elections ? (
          <Loading what="elections" />
        ) : elections.length === 0 ? (
          <p>No election has been published yet.</p>
        ) : (
          <div className="fill">
            <ElectionList elections={elections.slice(0, 3)} now={now} />
          </div>
        )}
      </section>
    </div>
  );
}
