import type { DateRange, Item } from "@gearshelf/shared";
import type { Db } from "../db.js";
import { BLOCKING_STATUSES } from "../domain/lifecycle.js";
import { notFound } from "../errors.js";

const ITEM_COLUMNS = `id, name, category, description,
  daily_price_cents AS dailyPriceCents, deposit_cents AS depositCents`;

export const listItems = (db: Db): Item[] =>
  db.prepare(`SELECT ${ITEM_COLUMNS} FROM items ORDER BY category, name`).all() as unknown as Item[];

export function getItem(db: Db, id: number): Item {
  const item = db.prepare(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = ?`).get(id);
  if (!item) throw notFound("Item");
  return item as unknown as Item;
}

/** Date ranges already reserved from `today` on. Says nothing about who reserved them. */
export function reservedRanges(db: Db, itemId: number, today: string): DateRange[] {
  getItem(db, itemId);
  const placeholders = BLOCKING_STATUSES.map(() => "?").join(", ");
  return db
    .prepare(
      `SELECT start_date AS startDate, end_date AS endDate FROM bookings
       WHERE item_id = ? AND status IN (${placeholders}) AND end_date >= ?
       ORDER BY start_date`,
    )
    .all(itemId, ...BLOCKING_STATUSES, today) as unknown as DateRange[];
}
