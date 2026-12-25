import type { Item, User } from "@gearshelf/shared";
import { useEffect, useState } from "react";
import { api } from "./api.js";
import { Assistant } from "./Assistant.js";
import { BookingForm } from "./BookingForm.js";
import { money, message } from "./format.js";

export interface Selection {
  item: Item;
  startDate?: string;
  endDate?: string;
}

export function Browse({ user, onSignIn }: { user: User | null; onSignIn: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Item[]>("/items").then(setItems, (e) => setError(message(e)));
  }, []);

  return (
    <>
      {user ? (
        <Assistant items={items} onPick={setSelected} />
      ) : (
        <p className="card">
          <button className="link" onClick={onSignIn}>
            Sign in
          </button>{" "}
          to book equipment or ask the assistant what you need.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {selected && (
        <BookingForm
          key={`${selected.item.id}-${selected.startDate}`}
          selection={selected}
          canBook={user?.role === "renter"}
          onClose={() => setSelected(null)}
        />
      )}
      <div className="grid">
        {items.map((item) => (
          <article key={item.id} className="card">
            <small>{item.category}</small>
            <h3>{item.name}</h3>
            <p>{item.description}</p>
            <p>
              <strong>{money(item.dailyPriceCents)}</strong> / day · deposit {money(item.depositCents)}
            </p>
            <button onClick={() => setSelected({ item })}>Check dates</button>
          </article>
        ))}
      </div>
    </>
  );
}
