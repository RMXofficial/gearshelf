import type { BookingDetail, DateRange } from "@gearshelf/shared";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import type { Selection } from "./Browse.js";
import { message, money, today } from "./format.js";

export function BookingForm({ selection, canBook, onClose }: { selection: Selection; canBook: boolean; onClose: () => void }) {
  const { item } = selection;
  const [startDate, setStart] = useState(selection.startDate ?? today());
  const [endDate, setEnd] = useState(selection.endDate ?? selection.startDate ?? today());
  const [reserved, setReserved] = useState<DateRange[]>([]);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const loadReserved = useCallback(() => {
    api<{ reserved: DateRange[] }>(`/items/${item.id}/availability`).then(
      (a) => setReserved(a.reserved),
      (e) => setError(message(e)),
    );
  }, [item.id]);
  useEffect(loadReserved, [loadReserved]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api<BookingDetail>("/bookings", { body: { itemId: item.id, startDate, endDate } });
      setDone(true);
      loadReserved();
    } catch (e) {
      setError(message(e));
    }
  }

  return (
    <section className="card selected">
      <div className="split">
        <h2>{item.name}</h2>
        <button onClick={onClose}>Close</button>
      </div>
      <p>
        {reserved.length
          ? `Already reserved: ${reserved.map((r) => `${r.startDate} to ${r.endDate}`).join("; ")}`
          : "No upcoming reservations."}
      </p>
      {canBook && !done && (
        <form className="row" onSubmit={submit}>
          <label>
            From
            <input type="date" value={startDate} min={today()} onChange={(e) => setStart(e.target.value)} required />
          </label>
          <label>
            To
            <input type="date" value={endDate} min={startDate} onChange={(e) => setEnd(e.target.value)} required />
          </label>
          <button className="primary">Request booking</button>
        </form>
      )}
      {done && <p className="success">Requested. A clerk will approve it. Deposit: {money(item.depositCents)}.</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
