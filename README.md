# SwiftShuttle — Limited-Capacity Bus & Shuttle Seat Booking

A full-stack, concurrency-safe seat booking system for intercity buses and shuttles built with **Node.js, Express, TypeScript, React, and PostgreSQL**.

Every seat hold, confirmation, cancellation, and TTL expiration is backed by database-level transactions, row locks, conditional updates, and constraints so inventory reconciles exactly under heavy concurrent load.

---

## Guarantees Implemented (G1–G5)

| Guarantee | Mechanism |
| --- | --- |
| **G1 — No Oversell** | `SELECT ... FROM events WHERE id = $1 FOR UPDATE` + conditional `UPDATE events SET remaining_seats = remaining_seats - $2 WHERE id = $1 AND remaining_seats >= $2` with `rowCount` check + database `CHECK (remaining_seats >= 0 AND remaining_seats <= capacity)`. |
| **G2 — Automatic Hold Expiry** | Lazy expiry (`expireStaleHoldsForEvent`) executes inside every event read/write transaction *and* a background sweeper (`sweepAllExpiredHolds`) runs every 5 seconds using strict `events -> holds` lock ordering. |
| **G3 — Idempotent Confirm** | `POST /api/holds/:holdId/confirm` requires `Idempotency-Key` (header or body). Stored in `idempotency_records` with `PRIMARY KEY (user_id, idempotency_key)` and `bookings` `UNIQUE (user_id, idempotency_key)`. Retries (sequential or concurrent, even after cancellation) return the stored result and never create a second booking. |
| **G4 — Server-Side Ownership** | `confirmHold`, `cancelHold`, and `cancelBooking` verify `user_id === req.user.id` server-side inside the DB transaction and return `403 Forbidden` otherwise. `/api/my-bookings` scopes queries strictly to `req.user.id`. |
| **G5 — Reconciled Books** | At every instant, `availableSeats + activeHeldSeats + confirmedSeats === capacity`, with zero double-releases on expired or cancelled records. |

---

## Project Structure

```text
seat-booking/
├── backend/
│   ├── migrations/
│   │   ├── 001_init.sql                  # Core PostgreSQL schema, CHECKs, UNIQUE constraints, indexes
│   │   └── 002_commercial_trip_fields.sql # Commercial route fields (operator, coach type, arrival, fare, archive)
│   ├── src/
│   │   ├── config.ts                # Env loading, numeric validation, Neon SSL & pool helpers
│   │   ├── db/database.ts           # Unified pg Pool (prod) & PGlite (local) adapter
│   │   ├── db/migrate.ts            # CLI migration runner
│   │   ├── db/seed.ts               # Idempotent sample intercity route seeding
│   │   ├── services/bookingService.ts # Core transactional hold/confirm/cancel/expiry logic
│   │   ├── routes/authRoutes.ts     # Signup, login, /me
│   │   ├── routes/bookingRoutes.ts  # Events, holds, confirms, cancellations, my-bookings
│   │   ├── auth.ts                  # scrypt password hashing + JWT auth middleware
│   │   ├── validation.ts            # Zod input schemas & UUID validation
│   │   ├── app.ts                   # Express app + static React serving + error handler
│   │   └── index.ts                 # Server bootstrap + demo trip seeding + TTL sweeper
│   └── tests/
│       ├── booking.test.ts          # Concurrency, TTL, idempotency, authz & ledger reconciliation tests
│       ├── concurrency100.test.ts   # 100-simultaneous-users vs 10-seats G1 stress test
│       └── config.test.ts           # Config, Neon SSL & sweeper unit tests
├── frontend/
│   ├── src/
│   │   ├── App.tsx                  # Auth, Search Hero, Trip Listings, Coach Seat Map, My Bookings
│   │   ├── api.ts                   # Typed fetch wrapper with Bearer auth & X-Server-Time sync
│   │   ├── utils.ts                 # Coach seat layout, trip filters/sorting, countdowns, idempotency helpers
│   │   ├── components/              # AuthView, Navbar, SearchHero, TripRow, SeatSelectionModal, MyBookingsView, CreateTripModal
│   │   ├── assets/                  # Editorial coach & terminal travel photography
│   │   └── styles.css               # Responsive light commercial travel UI
│   └── tests/utils.test.ts          # Frontend utility & API client tests
├── render.yaml                      # One-click Render Web Service + Managed PostgreSQL blueprint
├── PROMPTS.md                       # Dated AI prompt & debugging log
└── package.json                     # Workspace build/test/start scripts
```

---

## Local Setup & Running

### Prerequisites
- **Node.js 20+** (tested on Node v24.14.0)
- **PostgreSQL** (optional locally: if `DATABASE_URL` is omitted, the backend uses embedded **PGlite** PostgreSQL WASM persisted to `backend/data/pgdata`)

### 1. Install dependencies
```bash
npm run install:all
```

### 2. Configure environment (optional for local dev)
Copy `backend/.env.example` to `backend/.env`:
```bash
cp backend/.env.example backend/.env
```
If using a real PostgreSQL or **Neon** database locally or in production, set `DATABASE_URL` and a strong `JWT_SECRET`:
- **Neon PostgreSQL**: Paste your Neon connection string (`?sslmode=require`) into `DATABASE_URL`. Optionally set `DIRECT_DATABASE_URL` to your non-pooled Neon endpoint for `npm run migrate`. When a `neon.tech` URL is detected and `SWEEPER_INTERVAL_MS` is unset, the background sweeper defaults to `0` (lazy-only expiry on every read/write API call) so Neon compute can scale to zero when idle.
- **Separate test database**: `npm test` defaults to in-memory PGlite (`:memory:`) so production/local data is never touched. To run backend integration tests against PostgreSQL/Neon, pass a dedicated test database via `TEST_DATABASE_URL` (never equal to `DATABASE_URL`).

### 3. Run migrations & tests
```bash
npm run migrate
npm test
```
`npm test` runs both the backend (`test:backend`) and frontend (`test:frontend`) test suites.

### 4. Build and start the full app (backend + built React UI)
```bash
npm run build
npm start
```
Open **http://localhost:4000** in your browser.

For frontend hot-reload during development, run in two terminals:
```bash
npm --prefix backend run dev
npm --prefix frontend run dev
```

---

## API Endpoints

All endpoints except `/api/health`, `/api/auth/signup`, and `/api/auth/login` require `Authorization: Bearer <token>`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check + active DB driver (`postgres` or `pglite`) |
| `POST` | `/api/auth/signup` | Create account (`name`, `email`, `password`) |
| `POST` | `/api/auth/login` | Log in (`email`, `password`) |
| `GET` | `/api/auth/me` | Return current authenticated user |
| `GET` | `/api/events` | List bus trips with live availability (auto-expires stale holds) |
| `GET` | `/api/events/:eventId` | Single trip details & reconciled seat counts |
| `POST` | `/api/events` | Create trip (`name`, `capacity`, optional `origin`, `destination`, `operatorName`, `coachType`, `departureTime`, `arrivalTime`, `priceInr`) |
| `POST` | `/api/events/:eventId/holds` | Hold `1..N` seats (`seats`, optional `ttlSeconds` 1–600, default 120) |
| `POST` | `/api/holds/:holdId/confirm` | Confirm hold into booking; requires `Idempotency-Key` header or `idempotencyKey` |
| `POST` | `/api/holds/:holdId/cancel` | Cancel active hold and return seats (`DELETE /api/holds/:holdId` also supported) |
| `POST` | `/api/bookings/:bookingId/cancel` | Cancel confirmed booking and return seats (`DELETE /api/bookings/:bookingId` also supported) |
| `GET` | `/api/my-bookings` | List current user's holds and bookings |

---

## Deploying to Render (Free Tier + Managed PostgreSQL)

1. Push this repository to GitHub.
2. In [Render](https://render.com), click **New + -> Blueprint** and select your repository.
3. Render reads [`render.yaml`](./render.yaml), provisions a free **PostgreSQL** database (`swiftshuttle-db`) and a **Web Service** (`swiftshuttle-booking`), automatically injects `DATABASE_URL` and `JWT_SECRET`, builds the React frontend + TypeScript backend, runs migrations on startup, and exposes a public HTTPS URL.
