
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createDatabase, type Database } from '../src/db/database.js';
import { createApp } from '../src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function assertSeparateTestDatabase(testDatabaseUrl: string): void {
  const candidates = [
    process.env.DATABASE_URL?.trim(),
    process.env.DIRECT_DATABASE_URL?.trim(),
  ].filter((v): v is string => Boolean(v));

  const envPath = path.resolve(__dirname, '../.env');

  if (fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));

    if (parsed.DATABASE_URL?.trim()) {
      candidates.push(parsed.DATABASE_URL.trim());
    }

    if (parsed.DIRECT_DATABASE_URL?.trim()) {
      candidates.push(parsed.DIRECT_DATABASE_URL.trim());
    }
  }

  for (const prodUrl of candidates) {
    if (testDatabaseUrl === prodUrl) {
      throw new Error(
        'TEST_DATABASE_URL must point to a separate test database, not DATABASE_URL'
      );
    }

    try {
      const testParsed = new URL(testDatabaseUrl);
      const prodParsed = new URL(prodUrl);

      if (
        testParsed.hostname.toLowerCase() === prodParsed.hostname.toLowerCase() &&
        testParsed.pathname === prodParsed.pathname
      ) {
        throw new Error(
          'TEST_DATABASE_URL targets the same host and database name as production'
        );
      }
    } catch (err) {
      if (
        err instanceof Error &&
        err.message.includes('same host and database name')
      ) {
        throw err;
      }
    }
  }
}

let db: Database;
let server: http.Server;
let baseUrl: string;

const createdUserIds: string[] = [];
const createdEventIds: string[] = [];

async function api<T = unknown>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};

  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body:
      options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });

  const data = (await res.json()) as T;

  return {
    status: res.status,
    data,
  };
}

async function signupTestUser(
  runId: string,
  index: number
): Promise<{ token: string; userId: string }> {
  const res = await api<{
    token: string;
    user: { id: string };
  }>('/api/auth/signup', {
    method: 'POST',
    body: {
      name: `Concurrency User ${index}`,
      email: `conc_${runId}_${index}@test.local`,
      password: 'Password123!',
    },
  });

  assert.equal(res.status, 201);

  createdUserIds.push(res.data.user.id);

  return {
    token: res.data.token,
    userId: res.data.user.id,
  };
}

describe('G1 Concurrency Test: 100 Simultaneous Users vs 10 Seats', () => {
  before(async () => {
    // Never load backend/.env into process.env.
    // An explicitly empty databaseUrl prevents fallback to DATABASE_URL.
    const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();

    if (testDatabaseUrl) {
      assertSeparateTestDatabase(testDatabaseUrl);

      db = createDatabase({
        databaseUrl: testDatabaseUrl,
      });

      assert.equal(db.driver, 'postgres');
    } else {
      // Force isolated in-memory PGlite, even if DATABASE_URL
      // or DIRECT_DATABASE_URL exists in the shell environment.
      db = createDatabase({
        databaseUrl: '',
        pgliteDir: ':memory:',
      });

      assert.equal(db.driver, 'pglite');
    }

    await db.migrate();

    const app = createApp(db);

    server = app.listen(0);

    await new Promise<void>((resolve) => {
      server.once('listening', resolve);
    });

    const addr = server.address() as AddressInfo;

    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    try {
      // Delete only records created by this test run.
      if (db && createdEventIds.length > 0) {
        await db.query(
          'DELETE FROM events WHERE id = ANY($1::uuid[])',
          [createdEventIds]
        );
      }

      if (db && createdUserIds.length > 0) {
        await db.query(
          'DELETE FROM users WHERE id = ANY($1::uuid[])',
          [createdUserIds]
        );
      }
    } finally {
      if (server) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
        });
      }

      if (db) {
        await db.close();
      }
    }
  });

  it(
    'G1: allows exactly 10 seat holds and rejects 90 out of 100 simultaneous 1-seat requests',
    async () => {
      const runId = crypto.randomUUID().slice(0, 8);

      const organizer = await signupTestUser(runId, 0);

      // 1. Create a dedicated test event with exactly 10 seats.
      const tripRes = await api<{
        event: {
          id: string;
          capacity: number;
          availableSeats: number;
        };
      }>('/api/events', {
        method: 'POST',
        token: organizer.token,
        body: {
          name: `G1 Concurrency Shuttle (${runId})`,
          origin: 'Test Station A',
          destination: 'Test Station B',
          capacity: 10,
        },
      });

      assert.equal(tripRes.status, 201);

      const tripId = tripRes.data.event.id;

      createdEventIds.push(tripId);

      assert.equal(tripRes.data.event.capacity, 10);
      assert.equal(tripRes.data.event.availableSeats, 10);

      // 2. Pre-authenticate 100 independent test users.
      const users: Array<{
        token: string;
        userId: string;
      }> = [];

      for (let batchStart = 1; batchStart <= 100; batchStart += 10) {
        const batch = await Promise.all(
          Array.from({ length: 10 }, (_, offset) =>
            signupTestUser(runId, batchStart + offset)
          )
        );

        users.push(...batch);
      }

      assert.equal(users.length, 100);

      assert.equal(
        new Set(users.map((u) => u.userId)).size,
        100
      );

      // 3. Launch all 100 independent hold requests concurrently.
      type HoldResponse = {
        hold?: {
          id: string;
          userId: string;
          seats: number;
          status: string;
        };
        availableSeats?: number;
        error?: {
          code: string;
          message: string;
        };
      };

      const results = await Promise.all(
        users.map((u) =>
          api<HoldResponse>(`/api/events/${tripId}/holds`, {
            method: 'POST',
            token: u.token,
            body: {
              seats: 1,
            },
          })
        )
      );

      // 4. Verify exactly 10 successes and 90 insufficient-seat rejections.
      const successes = results.filter(
        (r) => r.status === 201
      );

      const rejections = results.filter(
        (r) => r.status === 409
      );

      const unexpected = results.filter(
        (r) => r.status !== 201 && r.status !== 409
      );

      assert.equal(unexpected.length, 0);
      assert.equal(successes.length, 10);
      assert.equal(rejections.length, 90);

      for (const r of rejections) {
        assert.equal(
          r.data.error?.code,
          'INSUFFICIENT_SEATS'
        );
      }

      // Verify unique winning hold IDs and user IDs.
      const winningHoldIds = new Set(
        successes.map((r) => r.data.hold!.id)
      );

      const winningUserIds = new Set(
        successes.map((r) => r.data.hold!.userId)
      );

      assert.equal(winningHoldIds.size, 10);
      assert.equal(winningUserIds.size, 10);

      // Verify successful requests observed each inventory level.
      const remainingSnapshots = successes
        .map((r) => r.data.availableSeats!)
        .sort((a, b) => a - b);

      assert.deepEqual(
        remainingSnapshots,
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
      );

      // 5. Verify final inventory directly in the database.
      const eventRow = await db.query<{
        capacity: number;
        remaining_seats: number;
      }>(
        `
        SELECT capacity, remaining_seats
        FROM events
        WHERE id = $1
        `,
        [tripId]
      );

      assert.equal(eventRow.rowCount, 1);

      assert.equal(
        Number(eventRow.rows[0].capacity),
        10
      );

      assert.equal(
        Number(eventRow.rows[0].remaining_seats),
        0
      );

      const holdAgg = await db.query<{
        hold_count: string;
        distinct_users: string;
        held_seats: string;
      }>(
        `
        SELECT
          COUNT(*)::text AS hold_count,
          COUNT(DISTINCT user_id)::text AS distinct_users,
          COALESCE(SUM(seats), 0)::text AS held_seats
        FROM holds
        WHERE event_id = $1
          AND status = 'active'
        `,
        [tripId]
      );

      assert.equal(
        Number(holdAgg.rows[0].hold_count),
        10
      );

      assert.equal(
        Number(holdAgg.rows[0].distinct_users),
        10
      );

      assert.equal(
        Number(holdAgg.rows[0].held_seats),
        10
      );

      // 6. Verify API inventory reconciliation.
      const eventApiRes = await api<{
        event: {
          capacity: number;
          availableSeats: number;
          activeHeldSeats: number;
          confirmedSeats: number;
        };
      }>(`/api/events/${tripId}`, {
        token: organizer.token,
      });

      assert.equal(eventApiRes.status, 200);

      assert.equal(
        eventApiRes.data.event.availableSeats,
        0
      );

      assert.equal(
        eventApiRes.data.event.activeHeldSeats,
        10
      );

      assert.equal(
        eventApiRes.data.event.confirmedSeats,
        0
      );

      assert.equal(
        eventApiRes.data.event.availableSeats +
          eventApiRes.data.event.activeHeldSeats +
          eventApiRes.data.event.confirmedSeats,
        eventApiRes.data.event.capacity
      );
    }
  );
});
