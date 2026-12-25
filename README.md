# GearShelf

> **Note:** this is a demonstration project, built for my portfolio to show how I approach a full-stack application. It is not a real product, and all data is fictional.

Equipment rental with refundable deposits: renters book cameras, drones and tools; clerks approve, hand over, take back and settle. An assistant turns a sentence like *"I need to film a wedding next Sat-Sun"* into suggested items and dates, using Claude when a key is configured and keyword rules otherwise.

A small portfolio project with invented data. No real payments are made.

**Stack:** TypeScript (strict), Fastify, SQLite (`node:sqlite`), zod, React + Vite, the official Anthropic SDK.

![Assistant suggestions, here from the keyword rules](docs/screenshots/assistant.png)
![A settled booking with its history, as a clerk](docs/screenshots/clerk-booking.png)

## Quick start

Needs Node.js 22.13 or newer.

```sh
npm install
npm run seed   # resets the local database to demo data
npm run dev    # web on http://localhost:5173, API on :3001
```

For Claude suggestions, copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. API calls are billed to that key.

### Demo logins

| Email | Role |
| --- | --- |
| `renter@gearshelf.test` | renter |
| `second.renter@gearshelf.test` | renter |
| `clerk@gearshelf.test` | clerk |

The password for all three is `gearshelf-demo-2026` (see `server/src/seed-data.ts`). These are for local demos only.

### Other commands

```sh
npm test            # domain, API and assistant tests; no network
npm run typecheck
npm run build && SESSION_SECRET=$(openssl rand -hex 32) npm start   # one server on :3001
SESSION_SECRET=$(openssl rand -hex 32) docker compose up --build
npm run eval                  # score the keyword rules
npm run eval -- --live        # score Claude (needs a key, costs money)
```

## Architecture

```mermaid
flowchart LR
  web[React app] -->|JSON over /api| routes[Fastify routes<br/>zod validation, auth]
  routes --> services[Booking services<br/>transactions]
  services --> domain[Pure domain<br/>lifecycle table, money, dates]
  services --> db[(SQLite)]
  routes --> assistant[Assistant]
  assistant -->|structured output| claude[Claude API]
  assistant -->|no key or any error| rules[Keyword rules]
```

| Path | Contents |
| --- | --- |
| `shared/` | API types used by server and web |
| `server/src/domain/` | Pure functions: lifecycle, settlement, dates |
| `server/src/services/` | Database reads and writes |
| `server/src/assistant/` | Claude call, output checks, fallback |
| `server/evals/` | 20 labelled requests and the scoring script |
| `web/src/` | React UI, plain CSS |

## Booking lifecycle

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> approved: approve (clerk)
  requested --> declined: decline (clerk)
  requested --> cancelled: cancel
  approved --> cancelled: cancel
  approved --> picked_up: pickup (clerk)
  picked_up --> returned: return (clerk)
  returned --> settled: settle (clerk)
```

## API

All paths start with `/api`. Money is in integer cents; dates are `YYYY-MM-DD` and inclusive.

| Method and path | Who | Notes |
| --- | --- | --- |
| `POST /auth/register` | anyone | creates a renter |
| `POST /auth/login` | anyone | returns a token; rate limited |
| `GET /me` | signed in | |
| `GET /items` | anyone | |
| `GET /items/:id/availability` | anyone | reserved date ranges, no renter details |
| `POST /bookings` | renter | `{itemId, startDate, endDate}`; 409 if dates are taken |
| `GET /bookings` | signed in | own (renter) or all (clerk); `status`, `page`, `pageSize` |
| `GET /bookings/:id` | owner or clerk | includes history |
| `POST /bookings/:id/actions` | by role | `{action, damageCents?}`; `settle` needs `Idempotency-Key` |
| `POST /assistant/suggest` | signed in | `{text}`; rate limited |

## Design decisions and trade-offs

- **One transition table.** Status changes and who may perform them live in `domain/lifecycle.ts`. The API returns each booking's allowed `actions`, so the UI does not repeat the rules.
- **Check and write in one `BEGIN IMMEDIATE` transaction.** Two requests cannot both pass the overlap check. SQLite serialises writers, which is fine for one shop and would not be for heavy write load.
- **Idempotent settlement.** The first response is stored against the clerk and key. A retry gets it back; the same key with different input is rejected.
- **Prices are copied onto the booking**, so editing the catalog does not rewrite history.
- **Small hand-written auth** (scrypt and HMAC-signed tokens from `node:crypto`) to keep the mechanics visible. A production system should use an established identity provider or library. The role is read from the database on each request.
- **Model output is untrusted.** It must match a schema, unknown item ids are dropped, and past or reversed dates are discarded. The model only suggests: booking still goes through the normal validated endpoint.
- **The fallback is deterministic**, so the app and its tests work with no key and no network.

## Limitations

- No payments: deposits and refunds are recorded, not moved.
- "Today" is the UTC date; there is no shop time zone.
- The clerk cannot backdate a return, so it is recorded on the day it is entered.
- An overdue item does not block new requests for later dates; it blocks their pickup until returned.
- Rate limits are in memory: they reset on restart and do not span instances. Behind a reverse proxy, client addresses would need `trustProxy`. Registration is not rate limited.
- The token is kept in `localStorage` and cannot be revoked before it expires (8 hours).
- No schema migrations, catalog management or password reset.
- The keyword rules are English only and miss paraphrases.
- The eval set is small and hand-labelled; treat its scores as a smoke test, not a benchmark.
- The UI has no automated tests.

## License

MIT
