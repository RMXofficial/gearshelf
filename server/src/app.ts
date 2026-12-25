import { existsSync } from "node:fs";
import fastifyStatic from "@fastify/static";
import type { BookingStatus, Session, User } from "@gearshelf/shared";
import Fastify, { type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { suggest } from "./assistant/suggest.js";
import type { ModelSuggester } from "./assistant/types.js";
import { hashPassword, issueToken, readToken, verifyPassword } from "./auth.js";
import type { Db } from "./db.js";
import { isIsoDate, todayUtc } from "./domain/dates.js";
import { TRANSITIONS } from "./domain/lifecycle.js";
import { AppError, conflict, tooMany, unauthorized } from "./errors.js";
import { createRateLimiter } from "./rate-limit.js";
import { getBooking, listBookings, performAction, requestBooking } from "./services/bookings.js";
import { listItems, reservedRanges } from "./services/catalog.js";

export interface AppOptions {
  db: Db;
  sessionSecret: string;
  /** Omit to use only the keyword rules. */
  model?: ModelSuggester;
  today?: () => string;
  webDist?: string;
  logger?: boolean;
}

const email = z.email().max(200).transform((value) => value.toLowerCase());
const credentials = z.object({ email, password: z.string().min(1).max(200) });
const newAccount = z.object({ email, password: z.string().min(10, "Use at least 10 characters").max(200) });
const idParam = z.object({ id: z.coerce.number().int().positive() });
const isoDate = z.string().refine(isIsoDate, "Expected a date as YYYY-MM-DD");
const bookingRequest = z.object({ itemId: z.number().int().positive(), startDate: isoDate, endDate: isoDate });
const bookingQuery = z.object({
  status: z.enum([...new Set(TRANSITIONS.flatMap((t) => [t.from, t.to]))] as [BookingStatus, ...BookingStatus[]]).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const actionBody = z.object({
  action: z.enum(["approve", "decline", "cancel", "pickup", "return", "settle"]),
  damageCents: z.number().int().min(0).max(100_000_000).optional(),
});
const idempotencyKey = z.string().min(8).max(100).optional();
const suggestBody = z.object({ text: z.string().trim().min(3).max(500) });

export async function buildApp(options: AppOptions) {
  const { db, sessionSecret, model, today = todayUtc } = options;
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 16 * 1024 });

  // Failed logins per address and account; model calls per user (they cost money).
  const loginLimit = createRateLimiter(5, 15 * 60_000);
  const assistantLimit = createRateLimiter(10, 60_000);
  // Verified against when the email is unknown, so both cases take about the same time.
  const decoyHash = await hashPassword("no-such-account");

  function currentUser(request: FastifyRequest): User {
    const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const id = token ? readToken(token, sessionSecret) : null;
    // The role is read from the database on every request, never from the client.
    const user = id ? db.prepare("SELECT id, email, role FROM users WHERE id = ?").get(id) : undefined;
    if (!user) throw unauthorized();
    return user as unknown as User;
  }

  const session = (user: User): Session => ({ token: issueToken(user.id, sessionSecret), user });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send({ error: error.code, message: error.message });
    }
    if (error instanceof ZodError) {
      const message = error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
      return reply.status(400).send({ error: "bad_request", message });
    }
    if (error.statusCode && error.statusCode < 500) {
      return reply.status(error.statusCode).send({ error: "bad_request", message: error.message });
    }
    request.log.error(error);
    return reply.status(500).send({ error: "internal", message: "Something went wrong" });
  });

  app.addHook("onSend", async (_request, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("content-security-policy", "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
  });

  app.post("/api/auth/register", async (request, reply) => {
    const body = newAccount.parse(request.body);
    const passwordHash = await hashPassword(body.password);
    // Self-registration only ever creates renters.
    const result = db
      .prepare("INSERT OR IGNORE INTO users (email, password_hash, role) VALUES (?, ?, 'renter')")
      .run(body.email, passwordHash);
    if (!result.changes) throw conflict("email_taken", "That email is already registered");
    const user: User = { id: Number(result.lastInsertRowid), email: body.email, role: "renter" };
    return reply.status(201).send(session(user));
  });

  app.post("/api/auth/login", async (request) => {
    const body = credentials.parse(request.body);
    const key = `${request.ip} ${body.email}`;
    if (!loginLimit.hit(key)) throw tooMany("Too many attempts. Try again in a few minutes");
    const row = db
      .prepare("SELECT id, email, role, password_hash AS passwordHash FROM users WHERE email = ?")
      .get(body.email) as unknown as (User & { passwordHash: string }) | undefined;
    const valid = await verifyPassword(body.password, row?.passwordHash ?? decoyHash);
    if (!row || !valid) throw unauthorized("Wrong email or password");
    loginLimit.reset(key);
    return session({ id: row.id, email: row.email, role: row.role });
  });

  app.get("/api/me", async (request) => currentUser(request));

  app.get("/api/items", async () => listItems(db));

  app.get("/api/items/:id/availability", async (request) => {
    const { id } = idParam.parse(request.params);
    return { itemId: id, reserved: reservedRanges(db, id, today()) };
  });

  app.post("/api/bookings", async (request, reply) => {
    const user = currentUser(request);
    const booking = requestBooking(db, user, bookingRequest.parse(request.body), today());
    return reply.status(201).send(booking);
  });

  app.get("/api/bookings", async (request) =>
    listBookings(db, currentUser(request), bookingQuery.parse(request.query)),
  );

  app.get("/api/bookings/:id", async (request) =>
    getBooking(db, currentUser(request), idParam.parse(request.params).id),
  );

  app.post("/api/bookings/:id/actions", async (request) => {
    const user = currentUser(request);
    const { id } = idParam.parse(request.params);
    const input = {
      ...actionBody.parse(request.body),
      idempotencyKey: idempotencyKey.parse(request.headers["idempotency-key"]),
    };
    return performAction(db, user, id, input, today());
  });

  app.post("/api/assistant/suggest", async (request) => {
    const user = currentUser(request);
    const { text } = suggestBody.parse(request.body);
    if (!assistantLimit.hit(String(user.id))) throw tooMany("Too many suggestions. Wait a minute");
    const { usage, ...suggestion } = await suggest(
      { text, today: today(), catalog: listItems(db) },
      model,
      (error) => request.log.warn({ err: error }, "model suggestion failed, using rules"),
    );
    if (usage) request.log.info({ usage }, "model suggestion");
    return suggestion;
  });

  // In production the API also serves the built web app.
  if (options.webDist && existsSync(options.webDist)) {
    await app.register(fastifyStatic, { root: options.webDist });
  }

  return app;
}
