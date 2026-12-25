import type {
  Booking,
  BookingAction,
  BookingDetail,
  BookingEvent,
  BookingStatus,
  DateRange,
  Page,
  User,
} from "@gearshelf/shared";
import { type Db, transaction } from "../db.js";
import { daysBetween, todayUtc } from "../domain/dates.js";
import { actionsFor, BLOCKING_STATUSES, findTransition, roleMay } from "../domain/lifecycle.js";
import { rentalCents, settle } from "../domain/money.js";
import { AppError, badRequest, conflict, forbidden, notFound } from "../errors.js";
import { getItem } from "./catalog.js";

export const MAX_RENTAL_DAYS = 30;

interface BookingRow {
  id: number;
  item_id: number;
  item_name: string;
  renter_id: number;
  renter_email: string;
  start_date: string;
  end_date: string;
  status: BookingStatus;
  daily_price_cents: number;
  deposit_cents: number;
  returned_on: string | null;
  late_fee_cents: number | null;
  damage_cents: number | null;
  refund_cents: number | null;
}

const SELECT_BOOKING = `
  SELECT b.*, i.name AS item_name, u.email AS renter_email
  FROM bookings b
  JOIN items i ON i.id = b.item_id
  JOIN users u ON u.id = b.renter_id`;

const toBooking = (row: BookingRow, viewer: User): Booking => ({
  id: row.id,
  itemId: row.item_id,
  itemName: row.item_name,
  renterEmail: row.renter_email,
  startDate: row.start_date,
  endDate: row.end_date,
  status: row.status,
  rentalCents: rentalCents(row.daily_price_cents, row.start_date, row.end_date),
  depositCents: row.deposit_cents,
  returnedOn: row.returned_on,
  settlement:
    row.refund_cents === null
      ? null
      : {
          lateFeeCents: row.late_fee_cents ?? 0,
          damageCents: row.damage_cents ?? 0,
          refundCents: row.refund_cents,
        },
  actions: actionsFor(row.status, viewer.role),
});

/** Renters get "not found" for other people's bookings, so ids cannot be probed. */
function findRow(db: Db, id: number, viewer: User): BookingRow {
  const row = db.prepare(`${SELECT_BOOKING} WHERE b.id = ?`).get(id) as unknown as BookingRow | undefined;
  if (!row || (viewer.role === "renter" && row.renter_id !== viewer.id)) throw notFound("Booking");
  return row;
}

function recordEvent(
  db: Db,
  bookingId: number,
  actor: User,
  action: BookingEvent["action"],
  from: BookingStatus | null,
  to: BookingStatus,
): void {
  db.prepare(
    `INSERT INTO booking_events (booking_id, actor_id, action, from_status, to_status, at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(bookingId, actor.id, action, from, to, new Date().toISOString());
}

export function getBooking(db: Db, viewer: User, id: number): BookingDetail {
  const booking = toBooking(findRow(db, id, viewer), viewer);
  const history = db
    .prepare(
      `SELECT e.action, e.from_status AS fromStatus, e.to_status AS toStatus, u.email AS actorEmail, e.at
       FROM booking_events e JOIN users u ON u.id = e.actor_id
       WHERE e.booking_id = ? ORDER BY e.id`,
    )
    .all(id) as unknown as BookingEvent[];
  return { ...booking, history };
}

export function listBookings(
  db: Db,
  viewer: User,
  query: { status?: BookingStatus; page: number; pageSize: number },
): Page<Booking> {
  const filters: string[] = [];
  const params: (string | number)[] = [];
  if (viewer.role === "renter") {
    filters.push("b.renter_id = ?");
    params.push(viewer.id);
  }
  if (query.status) {
    filters.push("b.status = ?");
    params.push(query.status);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const { total } = db.prepare(`SELECT COUNT(*) AS total FROM bookings b ${where}`).get(...params) as {
    total: number;
  };
  const rows = db
    .prepare(`${SELECT_BOOKING} ${where} ORDER BY b.id DESC LIMIT ? OFFSET ?`)
    .all(...params, query.pageSize, (query.page - 1) * query.pageSize) as unknown as BookingRow[];
  return { rows: rows.map((row) => toBooking(row, viewer)), total, page: query.page, pageSize: query.pageSize };
}

export function requestBooking(
  db: Db,
  renter: User,
  input: DateRange & { itemId: number },
  today = todayUtc(),
): BookingDetail {
  if (renter.role !== "renter") throw forbidden("Only renters can request bookings");
  if (input.startDate < today) throw badRequest("The start date is in the past");
  if (input.endDate < input.startDate) throw badRequest("The end date is before the start date");
  if (daysBetween(input.startDate, input.endDate) >= MAX_RENTAL_DAYS) {
    throw badRequest(`A rental can last at most ${MAX_RENTAL_DAYS} days`);
  }

  return transaction(db, () => {
    const item = getItem(db, input.itemId);
    const placeholders = BLOCKING_STATUSES.map(() => "?").join(", ");
    const clash = db
      .prepare(
        `SELECT 1 FROM bookings
         WHERE item_id = ? AND status IN (${placeholders}) AND start_date <= ? AND end_date >= ?`,
      )
      .get(item.id, ...BLOCKING_STATUSES, input.endDate, input.startDate);
    if (clash) throw conflict("dates_unavailable", "The item is already booked for some of those dates");

    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO bookings (item_id, renter_id, start_date, end_date, status, daily_price_cents, deposit_cents)
         VALUES (?, ?, ?, ?, 'requested', ?, ?)`,
      )
      .run(item.id, renter.id, input.startDate, input.endDate, item.dailyPriceCents, item.depositCents);
    const id = Number(lastInsertRowid);
    recordEvent(db, id, renter, "request", null, "requested");
    return getBooking(db, renter, id);
  });
}

export interface ActionInput {
  action: BookingAction;
  damageCents?: number;
  idempotencyKey?: string;
}

/** Applies one lifecycle action. Must run inside a transaction. */
function applyAction(db: Db, actor: User, id: number, input: ActionInput, today: string): BookingDetail {
  const row = findRow(db, id, actor);
  if (!roleMay(actor.role, input.action)) throw forbidden(`Your role cannot ${input.action} a booking`);
  const transition = findTransition(row.status, input.action);
  if (!transition) {
    throw conflict("illegal_transition", `Cannot ${input.action} a booking that is ${row.status}`);
  }

  if (input.action === "pickup") {
    if (today < row.start_date) throw conflict("too_early", "Pickup opens on the start date");
    if (today > row.end_date) throw conflict("expired", "The booked dates have passed; cancel this booking");
    const stillOut = db
      .prepare("SELECT 1 FROM bookings WHERE item_id = ? AND status = 'picked_up'")
      .get(row.item_id);
    if (stillOut) throw conflict("item_not_returned", "The item has not been returned by the previous renter");
  }

  db.prepare("UPDATE bookings SET status = ? WHERE id = ?").run(transition.to, id);
  if (input.action === "return") {
    db.prepare("UPDATE bookings SET returned_on = ? WHERE id = ?").run(today, id);
  }
  if (input.action === "settle") {
    const result = settle({
      depositCents: row.deposit_cents,
      dailyPriceCents: row.daily_price_cents,
      endDate: row.end_date,
      returnedOn: row.returned_on ?? today,
      damageCents: input.damageCents ?? 0,
    });
    db.prepare("UPDATE bookings SET late_fee_cents = ?, damage_cents = ?, refund_cents = ? WHERE id = ?").run(
      result.lateFeeCents,
      result.damageCents,
      result.refundCents,
      id,
    );
  }
  recordEvent(db, id, actor, input.action, row.status, transition.to);
  return getBooking(db, actor, id);
}

/**
 * `settle` moves money, so it requires an idempotency key: a retry with the same
 * key returns the stored response instead of failing or settling twice.
 */
export function performAction(
  db: Db,
  actor: User,
  id: number,
  input: ActionInput,
  today = todayUtc(),
): BookingDetail {
  if (input.damageCents !== undefined && input.action !== "settle") {
    throw badRequest("damageCents only applies to settle");
  }
  if (input.action !== "settle") {
    return transaction(db, () => applyAction(db, actor, id, input, today));
  }

  const key = input.idempotencyKey;
  if (!key) throw badRequest("The Idempotency-Key header is required to settle");
  if (!roleMay(actor.role, "settle")) throw forbidden("Your role cannot settle a booking");
  const fingerprint = JSON.stringify([id, input.damageCents ?? 0]);

  return transaction(db, () => {
    const previous = db
      .prepare("SELECT fingerprint, response FROM idempotency_keys WHERE actor_id = ? AND key = ?")
      .get(actor.id, key) as { fingerprint: string; response: string } | undefined;
    if (previous) {
      if (previous.fingerprint !== fingerprint) {
        throw new AppError(422, "idempotency_key_reused", "This key was used for a different request");
      }
      return JSON.parse(previous.response) as BookingDetail;
    }
    const booking = applyAction(db, actor, id, input, today);
    db.prepare("INSERT INTO idempotency_keys (actor_id, key, fingerprint, response) VALUES (?, ?, ?, ?)").run(
      actor.id,
      key,
      fingerprint,
      JSON.stringify(booking),
    );
    return booking;
  });
}
