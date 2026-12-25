import type { Booking, BookingStatus, Page } from "@gearshelf/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import { BookingPanel } from "./BookingPanel.js";
import { message, money, statusLabel } from "./format.js";

const STATUSES: BookingStatus[] = ["requested", "approved", "picked_up", "returned", "settled", "declined", "cancelled"];

export function Bookings() {
  const [status, setStatus] = useState<BookingStatus | "">("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<Booking> | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    const query = new URLSearchParams({ page: String(page), pageSize: "10", ...(status && { status }) });
    api<Page<Booking>>(`/bookings?${query}`).then(setData, (e) => setError(message(e)));
  }, [page, status]);
  useEffect(load, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <div className="split">
        <h2>Bookings</h2>
        <label>
          Status
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as BookingStatus | "");
              setPage(1);
            }}
          >
            <option value="">all</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {openId !== null && <BookingPanel key={openId} id={openId} onChange={load} onClose={() => setOpenId(null)} />}
      <div className="card scroll">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Item</th>
              <th>Renter</th>
              <th>Dates</th>
              <th>Rental</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data?.rows.map((b) => (
              <tr key={b.id}>
                <td>{b.id}</td>
                <td>{b.itemName}</td>
                <td>{b.renterEmail}</td>
                <td>
                  {b.startDate} to {b.endDate}
                </td>
                <td>{money(b.rentalCents)}</td>
                <td>
                  <span className={`badge ${b.status}`}>{statusLabel(b.status)}</span>
                </td>
                <td>
                  <button onClick={() => setOpenId(b.id)}>Open</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.total === 0 && <p>No bookings yet.</p>}
      </div>
      <div className="row">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span>
          Page {page} of {pages}
        </span>
        <button disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </>
  );
}
