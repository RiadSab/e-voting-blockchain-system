import { useState, type ChangeEvent } from "react";
import { checkCard, type IdCard } from "../api/server";
import { Notice } from "../ui/Feedback";

function readCard(text: string): IdCard {
  const value = JSON.parse(text);
  if (typeof value?.format !== "string" || typeof value?.dg1 !== "string" || typeof value?.signature !== "string") {
    throw new Error("Not a card");
  }
  return { format: value.format, dg1: value.dg1, signature: value.signature };
}

/** Mock of an NFC scan: a browser cannot read the chip, so the signed card data comes from a file. */
export function CardStep({ electionId, onAccepted }: { electionId: string; onAccepted: (card: IdCard) => void }) {
  const [state, setState] = useState<{ card: IdCard; holder: string } | { error: string } | "checking">();

  async function scan(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setState("checking");
    let card: IdCard;
    try {
      card = readCard(await file.text());
    } catch {
      setState({ error: "This file is not an ID card." });
      return;
    }
    try {
      const holder = await checkCard(electionId, card);
      setState({ card, holder: `${holder.givenNames} ${holder.surname}` });
    } catch (error) {
      setState({ error: (error as Error).message });
    }
  }

  return (
    <section className="stack">
      <h2>1. Scan your ID card</h2>
      <p>The card proves who you are and that you may vote in this election. Only a protected code of its number is kept.</p>
      <label className="button ghost scan-card">
        {state === "checking" ? "Reading the card…" : "Scan card"}
        <input type="file" accept="application/json,.json" className="visually-hidden" onChange={scan} disabled={state === "checking"} />
      </label>
      <small>Demo: choose a card file from infra/mock-cnie/cards.</small>
      {state && typeof state === "object" && "error" in state && <Notice tone="danger">{state.error}</Notice>}
      {state && typeof state === "object" && "card" in state && (
        <>
          <Notice tone="success">Card accepted: {state.holder}</Notice>
          <button className="button" onClick={() => onAccepted(state.card)}>
            Continue
          </button>
        </>
      )}
    </section>
  );
}
