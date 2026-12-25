import type { BookingAction, BookingDetail } from "@gearshelf/shared";
import { useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { message, money, statusLabel } from "./format.js";

export function BookingPanel({ id, onChange, onClose }: { id: number; onChange: () => void; onClose: () => void }) {
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [damage, setDamage] = useState("0");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // One key per intended settlement, so a retry after a lost response cannot settle twice.
  const settleKey = useRef<{ damageCents: number; key: string } | null>(null);

  useEffect(() => {
    api<BookingDetail>(`/bookings/${id}`).then(setBooking, (e) => setError(message(e)));
  }, [id]);

  async function act(action: BookingAction) {
    setBusy(true);
    setError("");
    try {
      let body: { action: BookingAction; damageCents?: number } = { action };
      let headers: Record<string, string> = {};
      if (action === "settle") {
        const damageCents = Math.round(Number(damage) * 100);
        if (settleKey.current?.damageCents !== damageCents) {
          settleKey.current = { damageCents, key: crypto.randomUUID() };
        }
        body = { action, damageCents };
        headers = { "idempotency-key": settleKey.current.key };
      }
      setBooking(await api<BookingDetail>(`/bookings/${id}/actions`, { body, headers }));
      onChange();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card selected">
      <div className="split">
        <h3>
          Booking #{id}
          {booking && ` · ${booking.itemName}`}
        </h3>
        <button onClick={onClose}>Close</button>
      </div>
      {error && <p className="error">{error}</p>}
      {booking && (
        <>
          <p>
            {booking.startDate} to {booking.endDate} · rental {money(booking.rentalCents)} · deposit{" "}
            {money(booking.depositCents)} · <span className={`badge ${booking.status}`}>{statusLabel(booking.status)}</span>
          </p>
          {booking.settlement && (
            <p className="success">
              Refund {money(booking.settlement.refundCents)} (late fee {money(booking.settlement.lateFeeCents)}, damage{" "}
              {money(booking.settlement.damageCents)})
            </p>
          )}
          <div className="row">
            {booking.actions.includes("settle") && (
              <label>
                Damage charge (€)
                <input type="number" min="0" step="0.01" value={damage} onChange={(e) => setDamage(e.target.value)} />
              </label>
            )}
            {booking.actions.map((action) => (
              <button key={action} className="primary" disabled={busy} onClick={() => void act(action)}>
                {action}
              </button>
            ))}
          </div>
          <h4>History</h4>
          <ul className="list">
            {booking.history.map((event, index) => (
              <li key={index}>
                <span>
                  <strong>{event.action}</strong> → {statusLabel(event.toStatus)} by {event.actorEmail}
                </span>
                <small>{new Date(event.at).toLocaleString()}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
