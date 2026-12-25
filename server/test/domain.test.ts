import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { issueToken, readToken, SESSION_TTL_SECONDS } from "../src/auth.js";
import { isIsoDate } from "../src/domain/dates.js";
import { actionsFor, findTransition, TRANSITIONS } from "../src/domain/lifecycle.js";
import { rentalCents, settle } from "../src/domain/money.js";

describe("lifecycle table", () => {
  it("has at most one transition per status and action", () => {
    const keys = TRANSITIONS.map((t) => `${t.from}:${t.action}`);
    assert.equal(new Set(keys).size, keys.length);
  });

  it("rejects skipping steps and leaving terminal states", () => {
    assert.equal(findTransition("requested", "pickup"), undefined);
    assert.equal(findTransition("picked_up", "cancel"), undefined);
    for (const status of ["settled", "declined", "cancelled"] as const) {
      assert.deepEqual(actionsFor(status, "clerk"), []);
    }
  });

  it("only lets renters cancel", () => {
    assert.deepEqual(actionsFor("requested", "renter"), ["cancel"]);
    assert.deepEqual(actionsFor("returned", "renter"), []);
  });
});

describe("money", () => {
  const base = { depositCents: 10_000, dailyPriceCents: 3_000, endDate: "2026-03-05", damageCents: 0 };

  it("bills both ends of the range", () => {
    assert.equal(rentalCents(3_000, "2026-03-05", "2026-03-05"), 3_000);
    assert.equal(rentalCents(3_000, "2026-02-27", "2026-03-02"), 12_000);
  });

  it("refunds the whole deposit for an early or on-time return", () => {
    assert.equal(settle({ ...base, returnedOn: "2026-03-04" }).refundCents, 10_000);
    assert.equal(settle({ ...base, returnedOn: "2026-03-05" }).refundCents, 10_000);
  });

  it("deducts late days and damage", () => {
    const result = settle({ ...base, returnedOn: "2026-03-07", damageCents: 1_500 });
    assert.deepEqual(result, { lateFeeCents: 6_000, damageCents: 1_500, refundCents: 2_500 });
  });

  it("never refunds less than zero", () => {
    assert.equal(settle({ ...base, returnedOn: "2026-04-05", damageCents: 99_999 }).refundCents, 0);
  });
});

describe("dates and tokens", () => {
  it("rejects dates that do not exist", () => {
    assert.ok(isIsoDate("2028-02-29"));
    assert.ok(!isIsoDate("2026-02-29"));
    assert.ok(!isIsoDate("2026-2-1"));
  });

  it("rejects forged and expired tokens", () => {
    const token = issueToken(7, "secret", 0);
    assert.equal(readToken(token, "secret", 1_000), 7);
    assert.equal(readToken(token, "other-secret", 1_000), null);
    assert.equal(readToken(`x${token}`, "secret", 1_000), null);
    assert.equal(readToken(token, "secret", (SESSION_TTL_SECONDS + 1) * 1000), null);
  });
});
