import type { Item, Suggestion } from "@gearshelf/shared";
import { type FormEvent, useState } from "react";
import { api } from "./api.js";
import type { Selection } from "./Browse.js";
import { message } from "./format.js";

export function Assistant({ items, onPick }: { items: Item[]; onPick: (selection: Selection) => void }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Suggestion | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResult(await api<Suggestion>("/assistant/suggest", { body: { text } }));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2>What are you working on?</h2>
      <form className="row" onSubmit={ask}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="I need to film a wedding next Sat-Sun"
          aria-label="Describe what you need"
          minLength={3}
          maxLength={500}
          required
        />
        <button className="primary" disabled={busy}>
          {busy ? "Thinking…" : "Suggest gear"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {result && (
        <>
          <small>
            Suggested by {result.source === "claude" ? "Claude" : "keyword rules"}
            {result.startDate && ` · ${result.startDate} to ${result.endDate}`}
          </small>
          {result.items.length === 0 && <p>Nothing in the catalog matches that.</p>}
          <ul className="list">
            {result.items.map(({ itemId, reason }) => {
              const item = items.find((i) => i.id === itemId);
              if (!item) return null;
              return (
                <li key={itemId}>
                  <span>
                    <strong>{item.name}</strong> — {reason}
                  </span>
                  <button onClick={() => onPick({ item, startDate: result.startDate, endDate: result.endDate })}>
                    Choose
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
