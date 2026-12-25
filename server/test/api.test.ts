import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BookingDetail, Page, Booking } from "@gearshelf/shared";
import { START, testApp } from "./helpers.js";

const request = { itemId: 1, startDate: START, endDate: "2026-03-04" };

async function setup() {
  const t = await testApp();
  const created = await t.call(t.renter, "POST", "/api/bookings", request);
  assert.equal(created.statusCode, 201);
  const { id } = created.json<BookingDetail>();
  const act = (token: string, action: string, extra: object = {}, headers = {}) =>
    t.call(token, "POST", `/api/bookings/${id}/actions`, { action, ...extra }, headers);
  return { ...t, id, act };
}

describe("bookings", () => {
  it("runs the whole lifecycle and records who did what", async () => {
    const t = await setup();
    for (const action of ["approve", "pickup"]) assert.equal((await t.act(t.clerk, action)).statusCode, 200);
    t.clock.today = "2026-03-05"; // one day late
    assert.equal((await t.act(t.clerk, "return")).statusCode, 200);
    const settled = await t.act(t.clerk, "settle", { damageCents: 500 }, { "idempotency-key": "settle-key-1" });

    const booking = settled.json<BookingDetail>();
    assert.equal(booking.status, "settled");
    assert.deepEqual(booking.settlement, { lateFeeCents: 4500, damageCents: 500, refundCents: 35_000 });
    assert.deepEqual(booking.history.map((e) => e.action), ["request", "approve", "pickup", "return", "settle"]);
    assert.equal(booking.history[0]?.actorEmail, "renter@gearshelf.test");
    assert.equal(booking.history[4]?.actorEmail, "clerk@gearshelf.test");
  });

  it("rejects illegal transitions without logging them", async () => {
    const t = await setup();
    const response = await t.act(t.clerk, "return");
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error, "illegal_transition");
    const booking = (await t.call(t.clerk, "GET", `/api/bookings/${t.id}`)).json<BookingDetail>();
    assert.equal(booking.history.length, 1);
  });

  it("refuses overlapping dates, including a shared boundary day, until cancelled", async () => {
    const t = await setup();
    const overlap = { itemId: 1, startDate: "2026-03-04", endDate: "2026-03-06" };
    assert.equal((await t.call(t.other, "POST", "/api/bookings", overlap)).statusCode, 409);
    assert.equal((await t.act(t.renter, "cancel")).statusCode, 200);
    assert.equal((await t.call(t.other, "POST", "/api/bookings", overlap)).statusCode, 201);
  });

  it("validates dates", async () => {
    const t = await testApp();
    for (const bad of [
      { startDate: "2026-03-01", endDate: "2026-03-02" },
      { startDate: "2026-03-05", endDate: "2026-03-04" },
      { startDate: "2026-03-05", endDate: "2026-05-05" },
      { startDate: "2026-02-30", endDate: "2026-03-05" },
    ]) {
      const response = await t.call(t.renter, "POST", "/api/bookings", { itemId: 1, ...bad });
      assert.equal(response.statusCode, 400, JSON.stringify(bad));
    }
  });

  it("keeps the next renter waiting while the item is still out", async () => {
    const t = await setup();
    await t.act(t.clerk, "approve");
    await t.act(t.clerk, "pickup");
    const later = await t.call(t.other, "POST", "/api/bookings", {
      itemId: 1,
      startDate: "2026-03-05",
      endDate: "2026-03-06",
    });
    const url = `/api/bookings/${later.json<BookingDetail>().id}/actions`;
    await t.call(t.clerk, "POST", url, { action: "approve" });
    t.clock.today = "2026-03-05";
    const pickup = await t.call(t.clerk, "POST", url, { action: "pickup" });
    assert.equal(pickup.json().error, "item_not_returned");
  });
});

describe("settlement idempotency", () => {
  async function returned() {
    const t = await setup();
    for (const action of ["approve", "pickup", "return"]) await t.act(t.clerk, action);
    const settle = (damageCents: number, key?: string) =>
      t.act(t.clerk, "settle", { damageCents }, key ? { "idempotency-key": key } : {});
    return { ...t, settle };
  }

  it("requires a key", async () => {
    const t = await returned();
    assert.equal((await t.settle(0)).statusCode, 400);
  });

  it("replays the first response and settles once", async () => {
    const t = await returned();
    const first = await t.settle(1000, "retry-me-123");
    const second = await t.settle(1000, "retry-me-123");
    assert.equal(second.statusCode, 200);
    assert.deepEqual(second.json(), first.json());
    assert.equal(second.json<BookingDetail>().history.filter((e) => e.action === "settle").length, 1);
  });

  it("rejects a reused key with different input, and a second settlement", async () => {
    const t = await returned();
    await t.settle(1000, "retry-me-123");
    assert.equal((await t.settle(2000, "retry-me-123")).statusCode, 422);
    assert.equal((await t.settle(1000, "another-key-456")).statusCode, 409);
  });
});

describe("access control", () => {
  it("requires a session", async () => {
    const t = await testApp();
    assert.equal((await t.app.inject({ url: "/api/bookings" })).statusCode, 401);
    assert.equal((await t.call("forged.token", "GET", "/api/me")).statusCode, 401);
  });

  it("hides other renters' bookings", async () => {
    const t = await setup();
    assert.equal((await t.call(t.other, "GET", `/api/bookings/${t.id}`)).statusCode, 404);
    assert.equal((await t.act(t.other, "cancel")).statusCode, 404);
    assert.equal((await t.call(t.other, "GET", "/api/bookings")).json<Page<Booking>>().total, 0);
    assert.equal((await t.call(t.clerk, "GET", "/api/bookings?status=requested")).json<Page<Booking>>().total, 1);
  });

  it("stops renters from doing clerk work", async () => {
    const t = await setup();
    assert.equal((await t.act(t.renter, "approve")).statusCode, 403);
    assert.equal((await t.act(t.renter, "settle", {}, { "idempotency-key": "nope-nope-1" })).statusCode, 403);
    assert.equal((await t.call(t.clerk, "POST", "/api/bookings", request)).statusCode, 403);
  });

  it("registers renters only, whatever the client sends", async () => {
    const t = await testApp();
    const payload = { email: "New@Example.test", password: "long-enough-pw", role: "clerk" };
    const response = await t.app.inject({ method: "POST", url: "/api/auth/register", payload });
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().user.role, "renter");
    assert.equal((await t.app.inject({ method: "POST", url: "/api/auth/register", payload })).statusCode, 409);
  });

  it("rate limits repeated failed logins", async () => {
    const t = await testApp();
    const attempt = () =>
      t.app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: "victim@example.test", password: "guess" },
      });
    for (let i = 0; i < 5; i++) assert.equal((await attempt()).statusCode, 401);
    assert.equal((await attempt()).statusCode, 429);
  });
});
