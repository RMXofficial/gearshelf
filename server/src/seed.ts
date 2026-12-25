import type { User } from "@gearshelf/shared";
import { hashPassword } from "./auth.js";
import { loadConfig } from "./config.js";
import { openDb, transaction } from "./db.js";
import { addDays, todayUtc } from "./domain/dates.js";
import { CATALOG, DEMO_PASSWORD, DEMO_USERS } from "./seed-data.js";
import { performAction, requestBooking } from "./services/bookings.js";

// Resets the database to demo data. With --if-empty it leaves existing data alone.
const db = openDb(loadConfig().databasePath);
const onlyIfEmpty = process.argv.includes("--if-empty");
if (!onlyIfEmpty && process.env.NODE_ENV === "production") {
  throw new Error("Refusing to erase a production database. Use --if-empty.");
}
const hasData = Boolean(db.prepare("SELECT 1 FROM users").get());

if (onlyIfEmpty && hasData) {
  console.log("Database already has data; not seeding.");
} else {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  transaction(db, () => {
    for (const table of ["idempotency_keys", "booking_events", "bookings", "items", "users"]) {
      db.exec(`DELETE FROM ${table}`);
    }
    const addUser = db.prepare("INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)");
    DEMO_USERS.forEach((user, index) => addUser.run(index + 1, user.email, passwordHash, user.role));
    const addItem = db.prepare(
      `INSERT INTO items (id, name, category, description, daily_price_cents, deposit_cents)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const i of CATALOG) {
      addItem.run(i.id, i.name, i.category, i.description, i.dailyPriceCents, i.depositCents);
    }
  });

  // Sample bookings go through the real services so their history is genuine.
  const clerk = { id: 1, ...DEMO_USERS[0] };
  const renter: User = { id: 2, ...DEMO_USERS[1] };
  const other: User = { id: 3, ...DEMO_USERS[2] };
  const today = todayUtc();
  const book = (who: User, itemId: number, from: number, to: number) =>
    requestBooking(db, who, { itemId, startDate: addDays(today, from), endDate: addDays(today, to) }, today).id;

  book(renter, 1, 7, 8);
  performAction(db, clerk, book(other, 3, 3, 5), { action: "approve" }, today);
  const out = book(renter, 9, 0, 2);
  performAction(db, clerk, out, { action: "approve" }, today);
  performAction(db, clerk, out, { action: "pickup" }, today);
  console.log(`Seeded ${CATALOG.length} items, ${DEMO_USERS.length} accounts and 3 bookings.`);
}
db.close();
