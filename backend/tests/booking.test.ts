import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createDatabase, Database } from '../src/db/database.js';
import { seedDemoRoutes } from '../src/db/seed.js';
import { createApp } from '../src/app.js';

let db: Database;
let server: http.Server;
let baseUrl: string;

async function api<T = unknown>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    ...(options.headers ?? {}),
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

let userCounter = 0;
async function signupUser(name?: string): Promise<{ token: string; userId: string }> {
  userCounter += 1;
  const email = `passenger${userCounter}_${Date.now()}@test.local`;
  const res = await api<{ token: string; user: { id: string } }>('/api/auth/signup', {
    method: 'POST',
    body: {
      name: name ?? `Passenger ${userCounter}`,
      email,
      password: 'Password123!',
    },
  });
  assert.equal(res.status, 201);
  return { token: res.data.token, userId: res.data.user.id };
}

async function createTrip(token: string, capacity: number, name = 'Express Bus') {
  const res = await api<{ event: { id: string; capacity: number; availableSeats: number } }>(
    '/api/events',
    {
      method: 'POST',
      token,
      body: {
        name,
        origin: 'Station A',
        destination: 'Station B',
        capacity,
      },
    }
  );
  assert.equal(res.status, 201);
  return res.data.event;
}

describe('Bus Seat Booking Backend (G1-G5 & Edge Cases)', () => {
  before(async () => {
    const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
    if (testDatabaseUrl) {
      if (
        process.env.DATABASE_URL &&
        testDatabaseUrl === process.env.DATABASE_URL.trim()
      ) {
        throw new Error(
          'TEST_DATABASE_URL must point to a separate test database, not DATABASE_URL'
        );
      }
      db = createDatabase({ databaseUrl: testDatabaseUrl });
    } else {
      db = createDatabase({ pgliteDir: ':memory:' });
    }
    await db.migrate();
    const app = createApp(db);
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  });

  it('enforces auth, validation, zero/negative, overflow, and malformed UUID checks', async () => {
    const unauth = await api('/api/events');
    assert.equal(unauth.status, 401);

    const badSignup = await api('/api/auth/signup', {
      method: 'POST',
      body: { name: 'A', email: 'not-an-email', password: '123' },
    });
    assert.equal(badSignup.status, 400);

    const { token } = await signupUser('Alice');

    for (const badCap of [0, -5, 1.5, 1000001]) {
      const res = await api('/api/events', {
        method: 'POST',
        token,
        body: { name: 'Bad Bus', capacity: badCap },
      });
      assert.equal(res.status, 400);
    }

    const trip = await createTrip(token, 5);

    for (const badSeats of [0, -1, 2.5, 1000001]) {
      const res = await api(`/api/events/${trip.id}/holds`, {
        method: 'POST',
        token,
        body: { seats: badSeats },
      });
      assert.equal(res.status, 400);
    }

    const badId = await api('/api/events/not-a-uuid', { token });
    assert.equal(badId.status, 400);
  });

  it('G1: guarantees zero oversell under 30 concurrent 1-seat hold requests on a 10-seat bus', async () => {
    const organizer = await signupUser('Organizer');
    const trip = await createTrip(organizer.token, 10, 'Rush Hour Shuttle');

    const users = await Promise.all(Array.from({ length: 30 }, () => signupUser()));

    const results = await Promise.all(
      users.map((u) =>
        api(`/api/events/${trip.id}/holds`, {
          method: 'POST',
          token: u.token,
          body: { seats: 1 },
        })
      )
    );

    const successes = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);

    assert.equal(successes.length, 10);
    assert.equal(conflicts.length, 20);

    const evRes = await api<{
      event: {
        capacity: number;
        availableSeats: number;
        activeHeldSeats: number;
        confirmedSeats: number;
      };
    }>(`/api/events/${trip.id}`, { token: organizer.token });

    assert.equal(evRes.data.event.availableSeats, 0);
    assert.equal(evRes.data.event.activeHeldSeats, 10);
    assert.equal(evRes.data.event.confirmedSeats, 0);
    assert.equal(
      evRes.data.event.availableSeats +
        evRes.data.event.activeHeldSeats +
        evRes.data.event.confirmedSeats,
      10
    );
  });

  it('G1: handles concurrent multi-seat holds fairly without overselling', async () => {
    const organizer = await signupUser('Organizer Multi');
    const trip = await createTrip(organizer.token, 10, 'Group Coach');
    const users = await Promise.all(Array.from({ length: 15 }, () => signupUser()));

    const results = await Promise.all(
      users.map((u) =>
        api(`/api/events/${trip.id}/holds`, {
          method: 'POST',
          token: u.token,
          body: { seats: 3 },
        })
      )
    );

    const successes = results.filter((r) => r.status === 201);
    assert.equal(successes.length, 3); // 3 * 3 = 9 seats

    const lastUser = await signupUser('Last Seat');
    const twoSeatsFail = await api(`/api/events/${trip.id}/holds`, {
      method: 'POST',
      token: lastUser.token,
      body: { seats: 2 },
    });
    assert.equal(twoSeatsFail.status, 409);

    const oneSeatOk = await api(`/api/events/${trip.id}/holds`, {
      method: 'POST',
      token: lastUser.token,
      body: { seats: 1 },
    });
    assert.equal(oneSeatOk.status, 201);
  });

  it('G2: automatically releases seats when hold TTL lapses', async () => {
    const organizer = await signupUser('TTL Organizer');
    const userA = await signupUser('User A');
    const userB = await signupUser('User B');
    const trip = await createTrip(organizer.token, 5, 'Short TTL Shuttle');

    const holdRes = await api<{ hold: { id: string } }>(
      `/api/events/${trip.id}/holds`,
      {
        method: 'POST',
        token: userA.token,
        body: { seats: 4, ttlSeconds: 1 },
      }
    );
    assert.equal(holdRes.status, 201);
    const holdId = holdRes.data.hold.id;

    const blockedRes = await api(`/api/events/${trip.id}/holds`, {
      method: 'POST',
      token: userB.token,
      body: { seats: 2 },
    });
    assert.equal(blockedRes.status, 409);

    await new Promise((r) => setTimeout(r, 1300));

    const nowOk = await api(`/api/events/${trip.id}/holds`, {
      method: 'POST',
      token: userB.token,
      body: { seats: 4 },
    });
    assert.equal(nowOk.status, 201);

    const confirmExpired = await api(`/api/holds/${holdId}/confirm`, {
      method: 'POST',
      token: userA.token,
      headers: { 'Idempotency-Key': 'expired-hold-confirm' },
    });
    assert.equal(confirmExpired.status, 410);

    const myRes = await api<{ holds: Array<{ id: string; status: string }> }>(
      '/api/my-bookings',
      { token: userA.token }
    );
    const myHold = myRes.data.holds.find((h) => h.id === holdId);
    assert.equal(myHold?.status, 'expired');
  });

  it('G3: confirm is idempotent across sequential and concurrent retries', async () => {
    const user = await signupUser('Idem User');
    const trip = await createTrip(user.token, 6, 'Idempotent Express');

    const hold1 = await api<{ hold: { id: string } }>(
      `/api/events/${trip.id}/holds`,
      {
        method: 'POST',
        token: user.token,
        body: { seats: 2 },
      }
    );
    const hold1Id = hold1.data.hold.id;

    const missingKey = await api(`/api/holds/${hold1Id}/confirm`, {
      method: 'POST',
      token: user.token,
    });
    assert.equal(missingKey.status, 400);

    const c1 = await api<{ booking: { id: string }; replayed: boolean }>(
      `/api/holds/${hold1Id}/confirm`,
      {
        method: 'POST',
        token: user.token,
        headers: { 'Idempotency-Key': 'key-seq-1' },
      }
    );
    assert.equal(c1.status, 201);
    assert.equal(c1.data.replayed, false);

    const c2 = await api<{ booking: { id: string }; replayed: boolean }>(
      `/api/holds/${hold1Id}/confirm`,
      {
        method: 'POST',
        token: user.token,
        headers: { 'Idempotency-Key': 'key-seq-1' },
      }
    );
    assert.equal(c2.status, 201);
    assert.equal(c2.data.replayed, true);
    assert.equal(c2.data.booking.id, c1.data.booking.id);

    const diffKey = await api(`/api/holds/${hold1Id}/confirm`, {
      method: 'POST',
      token: user.token,
      headers: { 'Idempotency-Key': 'key-seq-DIFFERENT' },
    });
    assert.equal(diffKey.status, 409);

    const hold2 = await api<{ hold: { id: string } }>(
      `/api/events/${trip.id}/holds`,
      {
        method: 'POST',
        token: user.token,
        body: { seats: 2 },
      }
    );
    const hold2Id = hold2.data.hold.id;

    const reusedOnOtherHold = await api(`/api/holds/${hold2Id}/confirm`, {
      method: 'POST',
      token: user.token,
      headers: { 'Idempotency-Key': 'key-seq-1' },
    });
    assert.equal(reusedOnOtherHold.status, 409);

    const parallelConfirms = await Promise.all(
      Array.from({ length: 10 }, () =>
        api<{ booking: { id: string } }>(`/api/holds/${hold2Id}/confirm`, {
          method: 'POST',
          token: user.token,
          headers: { 'Idempotency-Key': 'key-race-2' },
        })
      )
    );
    for (const res of parallelConfirms) {
      assert.equal(res.status, 201);
    }
    const uniqueBookingIds = new Set(parallelConfirms.map((r) => r.data.booking.id));
    assert.equal(uniqueBookingIds.size, 1);

    const evRes = await api<{ event: { confirmedSeats: number; availableSeats: number } }>(
      `/api/events/${trip.id}`,
      { token: user.token }
    );
    assert.equal(evRes.data.event.confirmedSeats, 4);
    assert.equal(evRes.data.event.availableSeats, 2);
  });

  it('G4: enforces server-side ownership on confirm and cancel', async () => {
    const owner = await signupUser('Owner');
    const attacker = await signupUser('Attacker');
    const trip = await createTrip(owner.token, 5, 'Private Coach');

    const holdRes = await api<{ hold: { id: string } }>(
      `/api/events/${trip.id}/holds`,
      {
        method: 'POST',
        token: owner.token,
        body: { seats: 2 },
      }
    );
    const holdId = holdRes.data.hold.id;

    const attackerConfirm = await api(`/api/holds/${holdId}/confirm`, {
      method: 'POST',
      token: attacker.token,
      headers: { 'Idempotency-Key': 'attack-1' },
    });
    assert.equal(attackerConfirm.status, 403);

    const attackerCancelHold = await api(`/api/holds/${holdId}/cancel`, {
      method: 'POST',
      token: attacker.token,
    });
    assert.equal(attackerCancelHold.status, 403);

    const ownerConfirm = await api<{ booking: { id: string } }>(
      `/api/holds/${holdId}/confirm`,
      {
        method: 'POST',
        token: owner.token,
        headers: { 'Idempotency-Key': 'owner-confirm-1' },
      }
    );
    assert.equal(ownerConfirm.status, 201);
    const bookingId = ownerConfirm.data.booking.id;

    const attackerCancelBooking = await api(`/api/bookings/${bookingId}/cancel`, {
      method: 'POST',
      token: attacker.token,
    });
    assert.equal(attackerCancelBooking.status, 403);

    const attackerList = await api<{ holds: unknown[]; bookings: unknown[] }>(
      '/api/my-bookings',
      { token: attacker.token }
    );
    assert.equal(attackerList.data.holds.length, 0);
    assert.equal(attackerList.data.bookings.length, 0);
  });

  it('G5: reconciles inventory accurately across holds, confirms, and cancellations without double-returning seats', async () => {
    const userA = await signupUser('Reconcile A');
    const userB = await signupUser('Reconcile B');
    const trip = await createTrip(userA.token, 12, 'Reconcile Liner');

    const hA = await api<{ hold: { id: string } }>(`/api/events/${trip.id}/holds`, {
      method: 'POST',
      token: userA.token,
      body: { seats: 3 },
    });
    const hB = await api<{ hold: { id: string } }>(`/api/events/${trip.id}/holds`, {
      method: 'POST',
      token: userB.token,
      body: { seats: 4 },
    });
    assert.equal(hA.status, 201);
    assert.equal(hB.status, 201);

    const confA = await api<{ booking: { id: string } }>(
      `/api/holds/${hA.data.hold.id}/confirm`,
      {
        method: 'POST',
        token: userA.token,
        headers: { 'Idempotency-Key': 'rec-a-1' },
      }
    );
    assert.equal(confA.status, 201);

    const cancelHoldB = await api(`/api/holds/${hB.data.hold.id}/cancel`, {
      method: 'POST',
      token: userB.token,
    });
    assert.equal(cancelHoldB.status, 200);

    const doubleCancelHoldB = await api(`/api/holds/${hB.data.hold.id}/cancel`, {
      method: 'POST',
      token: userB.token,
    });
    assert.equal(doubleCancelHoldB.status, 409);

    let ev = await api<{
      event: {
        capacity: number;
        availableSeats: number;
        activeHeldSeats: number;
        confirmedSeats: number;
      };
    }>(`/api/events/${trip.id}`, { token: userA.token });
    assert.equal(ev.data.event.availableSeats, 9);
    assert.equal(ev.data.event.activeHeldSeats, 0);
    assert.equal(ev.data.event.confirmedSeats, 3);

    const cancelBookingA = await api(`/api/bookings/${confA.data.booking.id}/cancel`, {
      method: 'POST',
      token: userA.token,
    });
    assert.equal(cancelBookingA.status, 200);

    const doubleCancelBookingA = await api(
      `/api/bookings/${confA.data.booking.id}/cancel`,
      {
        method: 'POST',
        token: userA.token,
      }
    );
    assert.equal(doubleCancelBookingA.status, 409);

    const retryAfterCancel = await api<{ booking: { id: string }; replayed: boolean }>(
      `/api/holds/${hA.data.hold.id}/confirm`,
      {
        method: 'POST',
        token: userA.token,
        headers: { 'Idempotency-Key': 'rec-a-1' },
      }
    );
    assert.equal(retryAfterCancel.status, 201);
    assert.equal(retryAfterCancel.data.replayed, true);
    assert.equal(retryAfterCancel.data.booking.id, confA.data.booking.id);

    ev = await api(`/api/events/${trip.id}`, { token: userA.token });
    assert.equal(ev.data.event.availableSeats, 12);
    assert.equal(ev.data.event.activeHeldSeats, 0);
    assert.equal(ev.data.event.confirmedSeats, 0);
    assert.equal(
      ev.data.event.availableSeats +
        ev.data.event.activeHeldSeats +
        ev.data.event.confirmedSeats,
      ev.data.event.capacity
    );
  });

  it('exposes X-Server-Time header and reconciles listEvents even after hold expiry', async () => {
    const user = await signupUser('List Ledger User');
    const trip = await createTrip(user.token, 5, 'List Ledger Shuttle');

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const serverTime = healthRes.headers.get('x-server-time');
    assert.ok(serverTime && !Number.isNaN(Date.parse(serverTime)));

    const holdRes = await api(`/api/events/${trip.id}/holds`, {
      method: 'POST',
      token: user.token,
      body: { seats: 3, ttlSeconds: 1 },
    });
    assert.equal(holdRes.status, 201);

    await new Promise((r) => setTimeout(r, 1200));

    const listRes = await api<{
      events: Array<{
        id: string;
        capacity: number;
        availableSeats: number;
        activeHeldSeats: number;
        confirmedSeats: number;
      }>;
    }>('/api/events', { token: user.token });

    const listed = listRes.data.events.find((e) => e.id === trip.id);
    assert.ok(listed);
    assert.equal(listed.availableSeats, 5);
    assert.equal(listed.activeHeldSeats, 0);
    assert.equal(listed.confirmedSeats, 0);
  });

  it('seeds commercial intercity routes idempotently across concurrent and repeated calls', async () => {
    const isolatedDb = createDatabase({ pgliteDir: ':memory:' });
    await isolatedDb.migrate();
    try {
      const results = await Promise.all([
        seedDemoRoutes(isolatedDb),
        seedDemoRoutes(isolatedDb),
      ]);
      assert.equal(results.filter(Boolean).length, 1);

      // Repeated call must remain idempotent and create zero duplicates
      const repeat = await seedDemoRoutes(isolatedDb);
      assert.equal(repeat, false);

      const countRes = await isolatedDb.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM events WHERE is_archived = FALSE'
      );
      assert.equal(Number(countRes.rows[0]?.count ?? 0), 6);
    } finally {
      await isolatedDb.close();
    }
  });

  it('shows confirmed bookings only in the owning user My Bookings and separates expired holds from global trip counts', async () => {
    const userA = await signupUser('Booking Owner A');
    const userB = await signupUser('Other Passenger B');
    const trip = await createTrip(userA.token, 10, 'Visibility Express');

    // User A holds 2 seats and confirms
    const holdConfirmRes = await api<{ hold: { id: string } }>(
      `/api/events/${trip.id}/holds`,
      {
        method: 'POST',
        token: userA.token,
        body: { seats: 2 },
      }
    );
    assert.equal(holdConfirmRes.status, 201);

    const confirmRes = await api<{ booking: { id: string; userId: string; status: string } }>(
      `/api/holds/${holdConfirmRes.data.hold.id}/confirm`,
      {
        method: 'POST',
        token: userA.token,
        headers: { 'Idempotency-Key': 'visibility-confirm-a1' },
      }
    );
    assert.equal(confirmRes.status, 201);
    assert.equal(confirmRes.data.booking.userId, userA.userId);
    assert.equal(confirmRes.data.booking.status, 'confirmed');

    // User A also has a 1-seat hold that expires
    const expiredHoldRes = await api<{ hold: { id: string } }>(
      `/api/events/${trip.id}/holds`,
      {
        method: 'POST',
        token: userA.token,
        body: { seats: 1, ttlSeconds: 1 },
      }
    );
    assert.equal(expiredHoldRes.status, 201);
    await new Promise((r) => setTimeout(r, 1200));

    // User B sees global booked count (2) on Home /events, but 0 personal bookings in /my-bookings
    const userBEvents = await api<{
      events: Array<{ id: string; confirmedSeats: number; availableSeats: number }>;
    }>('/api/events', { token: userB.token });
    const tripForB = userBEvents.data.events.find((e) => e.id === trip.id);
    assert.ok(tripForB);
    assert.equal(tripForB.confirmedSeats, 2);
    assert.equal(tripForB.availableSeats, 8);

    const userBBookings = await api<{ holds: unknown[]; bookings: unknown[] }>(
      '/api/my-bookings',
      { token: userB.token }
    );
    assert.equal(userBBookings.status, 200);
    assert.equal(userBBookings.data.bookings.length, 0);
    assert.equal(userBBookings.data.holds.length, 0);

    // User A sees their confirmed booking in bookings and their expired hold separately in holds
    const userABookings = await api<{
      holds: Array<{ id: string; status: string }>;
      bookings: Array<{
        id: string;
        userId: string;
        status: string;
        seats: number;
        eventName: string;
      }>;
    }>('/api/my-bookings', { token: userA.token });

    assert.equal(userABookings.status, 200);
    assert.equal(userABookings.data.bookings.length, 1);
    assert.equal(userABookings.data.bookings[0].id, confirmRes.data.booking.id);
    assert.equal(userABookings.data.bookings[0].userId, userA.userId);
    assert.equal(userABookings.data.bookings[0].status, 'confirmed');
    assert.equal(userABookings.data.bookings[0].seats, 2);
    assert.equal(userABookings.data.bookings[0].eventName, 'Visibility Express');

    const expiredHold = userABookings.data.holds.find(
      (h) => h.id === expiredHoldRes.data.hold.id
    );
    assert.equal(expiredHold?.status, 'expired');

    // Archiving an event hides it from Home (/api/events) while preserving it in My Bookings (/api/my-bookings)
    await db.query('UPDATE events SET is_archived = TRUE WHERE id = $1', [trip.id]);
    const afterArchiveEvents = await api<{ events: Array<{ id: string }> }>(
      '/api/events',
      { token: userA.token }
    );
    assert.equal(
      afterArchiveEvents.data.events.some((e) => e.id === trip.id),
      false
    );

    const afterArchiveMyBookings = await api<{
      bookings: Array<{ id: string }>;
      holds: Array<{ id: string }>;
    }>('/api/my-bookings', { token: userA.token });
    assert.equal(afterArchiveMyBookings.data.bookings.length, 1);
    assert.equal(
      afterArchiveMyBookings.data.bookings[0].id,
      confirmRes.data.booking.id
    );
  });
});
