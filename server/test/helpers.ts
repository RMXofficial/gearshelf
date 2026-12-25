import type { Session, User } from "@gearshelf/shared";
import { buildApp } from "../src/app.js";
import type { ModelSuggester } from "../src/assistant/types.js";
import { hashPassword } from "../src/auth.js";
import { openDb } from "../src/db.js";
import { CATALOG, DEMO_PASSWORD, DEMO_USERS } from "../src/seed-data.js";

export const START = "2026-03-02"; // a Monday

/** A fresh in-memory app with demo accounts, items and a clock the test controls. */
export async function testApp(model?: ModelSuggester) {
  const db = openDb(":memory:");
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  for (const u of DEMO_USERS) {
    db.prepare("INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)").run(u.email, passwordHash, u.role);
  }
  for (const i of CATALOG) {
    db.prepare("INSERT INTO items VALUES (?, ?, ?, ?, ?, ?)").run(
      i.id, i.name, i.category, i.description, i.dailyPriceCents, i.depositCents,
    );
  }

  const clock = { today: START };
  const app = await buildApp({ db, sessionSecret: "test-secret-".repeat(4), model, today: () => clock.today });

  const login = async (email: User["email"]) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email, password: DEMO_PASSWORD },
    });
    return response.json<Session>().token;
  };

  const call = (token: string, method: "GET" | "POST", url: string, payload?: object, headers = {}) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}`, ...headers } });

  return {
    app,
    db,
    clock,
    call,
    clerk: await login("clerk@gearshelf.test"),
    renter: await login("renter@gearshelf.test"),
    other: await login("second.renter@gearshelf.test"),
  };
}
