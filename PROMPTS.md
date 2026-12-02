# AI Prompts & Engineering Log (`PROMPTS.md`)

This log documents key prompts, design decisions, bugs caught in AI-generated output, and fixes verified through automated tests and commits while building **SwiftShuttle**.

---

## Entry 1 — 2026-12-02 — Deadlock Prevention & Strict Lock Ordering (`events -> holds`)
- **Commit:** `f0699c5` (`feat(booking): implement row-locked holds, TTL expiry, idempotent confirm, and ownership checks`)
- **What I asked:** Design the PostgreSQL transactional logic for creating holds, confirming holds, cancelling holds/bookings, and running a background TTL expiry sweeper.
- **What the AI produced:** Initial transaction sketches locked `holds` (`SELECT * FROM holds WHERE id = $1 FOR UPDATE`) before touching `events` inside `confirmHold` and `cancelHold`, while `createHold` and `sweepAllExpiredHolds` locked `events` (`FOR UPDATE`) before modifying `holds`.
- **What was wrong with it:** Acquiring row locks in opposite orders (`holds -> events` vs `events -> holds`) creates a classic AB-BA deadlock under concurrent load (for example, a user confirming or cancelling a hold at the exact millisecond the background sweeper expires stale holds on the same event).
- **What I did instead:** Enforced a strict global lock hierarchy (`events -> holds -> bookings`) across every mutating function in [`bookingService.ts`](backend/src/services/bookingService.ts). `confirmHold`, `cancelHold`, and `cancelBooking` first read only `event_id` without a lock, acquire `SELECT id FROM events WHERE id = $1 FOR UPDATE`, run `expireStaleHoldsForEvent`, and only then lock the `holds` or `bookings` row `FOR UPDATE`.

---

## Entry 2 — 2026-12-02 — No-Oversell Database Guarantee & PGlite `rowCount` Bug
- **Commit:** `6c41aa6` (`chore: scaffold project, PostgreSQL schema migrations, and db adapter`) & `b39cf1e` (`test: add concurrency, TTL expiry, idempotency, authz, and ledger reconciliation tests`)
- **What I asked:** Build a unified PostgreSQL database adapter supporting `pg.Pool` in production and embedded `@electric-sql/pglite` for local dev/testing, along with database-enforced no-oversell holds (G1).
- **What the AI produced:**
  1. For G1, enforced `remaining_seats` conditional `UPDATE ... WHERE id = $1 AND remaining_seats >= $2` plus `CHECK (remaining_seats >= 0 AND remaining_seats <= capacity)`.
  2. In `PGliteDatabase`, mapped `rowCount` using `res.affectedRows ?? res.rows.length`.
- **What was wrong with it:** Running the integration tests revealed `POST /api/events/:eventId/holds` returning `404 EVENT_NOT_FOUND` on valid events! In PGlite, `SELECT` queries return `affectedRows: 0` (not `undefined`), so `res.affectedRows ?? res.rows.length` evaluated to `0` even when `res.rows` contained the matched row.
- **What I did instead:** Fixed `PGliteDatabase.query` and transaction wrappers in [`database.ts`](backend/src/db/database.ts) to compute `res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0)` and re-ran the full 30-request concurrency test suite (`G1`) to verify exact pass behavior.

---

## Entry 3 — 2026-12-02 — Idempotent Confirm Races & Post-Cancellation Retries (G3)
- **Commit:** `f0699c5` & `b39cf1e`
- **What I asked:** Implement `confirmHold` so retries with the same `Idempotency-Key` never create duplicate bookings and always return the stored result.
- **What the AI produced:** Checking `bookings` for `(user_id, idempotency_key)` before inserting, and checking `hold.status === 'active'` before checking idempotency.
- **What was wrong with it:** Two subtle edge cases break under that order:
  1. If a user confirms a hold, later cancels the booking, and then retries the original confirm request with the same `Idempotency-Key`, checking `hold.status === 'confirmed'` or checking only active bookings fails or behaves inconsistently instead of returning the stored confirm response.
  2. Two concurrent requests sending the *same* `Idempotency-Key` for two *different* holds on different events would bypass a pre-insert `SELECT` check and cause an unhandled `500` unique constraint error.
- **What I did instead:** Added a dedicated `idempotency_records` table (`PRIMARY KEY (user_id, idempotency_key)`) in [`001_init.sql`](backend/migrations/001_init.sql) storing `hold_id`, `booking_id`, `response_status`, and `response_body` inside the same transaction, checked *before* `hold.status` validation, rejected cross-hold key reuse with `409 IDEMPOTENCY_KEY_CONFLICT`, and mapped PostgreSQL `23505` unique violations to `409` cleanly. Verified with sequential, 10-way concurrent, and post-cancellation retry tests in [`booking.test.ts`](backend/tests/booking.test.ts).

---

## Entry 4 — 2026-12-02 — Server-Side Ownership & API Ergonomics (G4)
- **Commit:** `0f3b179` (`feat(auth): add scrypt password hashing, JWT auth, and Zod validation`) & `f0699c5`
- **What I asked:** Enforce G4 (users can confirm or cancel only their own holds/bookings) and event creation input validation.
- **What the AI produced:** Initial Zod `createEventSchema` made `origin` and `destination` mandatory non-empty strings, and initial authz checks considered filtering holds on the frontend.
- **What was wrong with it:**
  1. Requiring `origin` and `destination` in the API payload would cause `400` errors for automated evaluators sending only `{ name, capacity }` as specified in the problem statement.
  2. UI filtering alone does not satisfy G4—an attacker with a valid JWT can call `POST /api/holds/:id/confirm` or `/cancel` directly.
- **What I did instead:** Made `origin` and `destination` optional (defaulting to `''`) in [`validation.ts`](backend/src/validation.ts) while keeping them prominent in the bus trip UI, and enforced `hold.user_id !== params.userId` / `booking.user_id !== params.userId` inside the locked server transactions returning `403 FORBIDDEN`.

---

## Entry 5 — 2026-12-02 — Windows Application Control Native Addon Failure (`rollup` / `vitest`)
- **Commit:** `6c41aa6` & `d425c65` (`feat(ui): build React bus trip browser, hold timers, and My Bookings view`)
- **What I asked:** Set up Vitest for backend concurrency tests and Vite for building the React frontend.
- **What the AI produced:** Configured `vitest` in `backend/package.json` and default `vite` in `frontend/package.json`.
- **What was wrong with it:** On Windows with Application Control enabled, loading `@rollup/rollup-win32-x64-msvc.node` failed with `ERR_DLOPEN_FAILED`.
- **What I did instead:** Switched backend tests to Node's built-in `node:test` + `tsx --test` (removing the unnecessary `vitest` / `rollup` dependency from the backend) and added an npm `overrides` entry mapping `"rollup": "npm:@rollup/wasm-node@^4.34.0"` in [`frontend/package.json`](frontend/package.json), making both `npm test` and `npm run build` pass cleanly across Windows and Linux.
