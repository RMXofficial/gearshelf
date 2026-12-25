import { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('renter', 'clerk'))
);
CREATE TABLE IF NOT EXISTS items (
  id                INTEGER PRIMARY KEY,
  name              TEXT NOT NULL,
  category          TEXT NOT NULL,
  description       TEXT NOT NULL,
  daily_price_cents INTEGER NOT NULL CHECK (daily_price_cents > 0),
  deposit_cents     INTEGER NOT NULL CHECK (deposit_cents >= 0)
);
CREATE TABLE IF NOT EXISTS bookings (
  id                INTEGER PRIMARY KEY,
  item_id           INTEGER NOT NULL REFERENCES items(id),
  renter_id         INTEGER NOT NULL REFERENCES users(id),
  start_date        TEXT NOT NULL,
  end_date          TEXT NOT NULL CHECK (end_date >= start_date),
  status            TEXT NOT NULL,
  -- Prices are copied at request time so later catalog edits never change a booking.
  daily_price_cents INTEGER NOT NULL,
  deposit_cents     INTEGER NOT NULL,
  returned_on       TEXT,
  late_fee_cents    INTEGER,
  damage_cents      INTEGER,
  refund_cents      INTEGER CHECK (refund_cents >= 0)
);
CREATE INDEX IF NOT EXISTS bookings_by_item ON bookings (item_id, status, start_date);
CREATE INDEX IF NOT EXISTS bookings_by_renter ON bookings (renter_id);
CREATE TABLE IF NOT EXISTS booking_events (
  id          INTEGER PRIMARY KEY,
  booking_id  INTEGER NOT NULL REFERENCES bookings(id),
  actor_id    INTEGER NOT NULL REFERENCES users(id),
  action      TEXT NOT NULL,
  from_status TEXT,
  to_status   TEXT NOT NULL,
  at          TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  actor_id    INTEGER NOT NULL REFERENCES users(id),
  key         TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  response    TEXT NOT NULL,
  PRIMARY KEY (actor_id, key)
);
`;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  return db;
}

/**
 * Runs `work` atomically. IMMEDIATE takes the write lock up front, so a
 * check-then-write (overlap, status) cannot race another process.
 * `work` must be synchronous.
 */
export function transaction<T>(db: Db, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
