import { useElections } from "../lib/queries";
import { useNow } from "../lib/useNow";
import { ElectionList } from "../ui/ElectionParts";
import { LoadError, Loading } from "../ui/Feedback";

export function ElectionsPage() {
  const { data: elections, error, refetch } = useElections();
  const now = useNow();

  return (
    <div className="page">
      <h1>Elections</h1>
      {error ? (
        <LoadError error={error} retry={refetch} />
      ) : !elections ? (
        <Loading what="elections" />
      ) : elections.length === 0 ? (
        <p>No election has been published yet.</p>
      ) : (
        <ElectionList elections={elections} now={now} />
      )}
    </div>
  );
}
