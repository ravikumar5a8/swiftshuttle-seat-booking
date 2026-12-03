import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanupResolvedIdempotencyKeys,
  computeFleetMetrics,
  filterEvents,
  formatCountdown,
  formatSyncTime,
  getOrCreateIdempotencyKey,
  getTripAvailabilityState,
  IDEM_KEY_PREFIX,
  parseDepartureTimeToIso,
  parseRequestedSeats,
  type StorageLike,
} from '../src/utils.ts';
import {
  api,
  getServerNowMs,
  resetServerClockOffset,
  syncServerClockOffset,
} from '../src/api.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

describe('Frontend Utilities & API Client', () => {
  beforeEach(() => {
    resetServerClockOffset();
  });

  it('formats TTL countdowns and clamps expired or invalid timestamps to 00:00', () => {
    const now = Date.parse('2026-12-02T12:00:00.000Z');
    const future = '2026-12-02T12:01:35.000Z';
    const past = '2026-12-02T11:59:50.000Z';

    assert.deepEqual(formatCountdown(future, now), {
      text: '01:35',
      secondsLeft: 95,
    });
    assert.deepEqual(formatCountdown(past, now), {
      text: '00:00',
      secondsLeft: 0,
    });
    assert.deepEqual(formatCountdown('invalid-date', now), {
      text: '00:00',
      secondsLeft: 0,
    });
  });

  it('persists idempotency keys per active hold and cleans up resolved holds', () => {
    const storage = createMemoryStorage();
    const k1 = getOrCreateIdempotencyKey('hold-1', storage);
    const k1Again = getOrCreateIdempotencyKey('hold-1', storage);
    const k2 = getOrCreateIdempotencyKey('hold-2', storage);

    assert.equal(k1, k1Again);
    assert.notEqual(k1, k2);
    assert.equal(storage.store.has(`${IDEM_KEY_PREFIX}hold-1`), true);
    assert.equal(storage.store.has(`${IDEM_KEY_PREFIX}hold-2`), true);

    const removed = cleanupResolvedIdempotencyKeys(
      [
        { id: 'hold-1', status: 'confirmed' },
        { id: 'hold-2', status: 'active' },
      ],
      storage
    );

    assert.equal(removed, 1);
    assert.equal(storage.store.has(`${IDEM_KEY_PREFIX}hold-1`), false);
    assert.equal(storage.store.has(`${IDEM_KEY_PREFIX}hold-2`), true);
  });

  it('validates requested seat counts and departure timestamps', () => {
    assert.deepEqual(parseRequestedSeats('3', 5), { ok: true, seats: 3 });
    assert.equal(parseRequestedSeats('', 5).ok, false);
    assert.equal(parseRequestedSeats('0', 5).ok, false);
    assert.equal(parseRequestedSeats('1.5', 5).ok, false);
    assert.equal(parseRequestedSeats('6', 5).ok, false);

    assert.equal(parseDepartureTimeToIso(''), null);
    assert.ok(parseDepartureTimeToIso('2026-12-03T10:30')?.endsWith('Z'));
    assert.throws(() => parseDepartureTimeToIso('not-a-date'));
  });

  it('syncs server clock offset from X-Server-Time and fetches trip details', async () => {
    const clientNow = Date.parse('2026-12-02T12:00:00.000Z');
    syncServerClockOffset('2026-12-02T12:00:10.000Z', clientNow);
    assert.equal(getServerNowMs(clientNow), clientNow + 10_000);

    const memStorage = createMemoryStorage();
    memStorage.setItem('swiftshuttle_auth_token', 'test-jwt-token');
    const originalStorage = (globalThis as { localStorage?: StorageLike }).localStorage;
    const originalFetch = globalThis.fetch;

    (globalThis as { localStorage?: StorageLike }).localStorage = memStorage;
    let capturedAuth: string | null = null;
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string> | undefined;
      capturedAuth = headers?.['Authorization'] ?? null;
      return new Response(
        JSON.stringify({
          event: {
            id: 'ev-1',
            organizerId: 'org-1',
            organizerName: 'Dispatch',
            name: 'Express #101',
            origin: 'A',
            destination: 'B',
            departureTime: null,
            capacity: 20,
            availableSeats: 15,
            activeHeldSeats: 2,
            confirmedSeats: 3,
            createdAt: '2026-12-02T10:00:00.000Z',
          },
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-Server-Time': new Date(Date.now() + 5000).toISOString(),
          },
        }
      );
    }) as typeof fetch;

    try {
      const res = await api.getEvent('ev-1');
      assert.equal(capturedAuth, 'Bearer test-jwt-token');
      assert.equal(res.event.id, 'ev-1');
      assert.equal(res.event.availableSeats, 15);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalStorage === undefined) {
        delete (globalThis as { localStorage?: StorageLike }).localStorage;
      } else {
        (globalThis as { localStorage?: StorageLike }).localStorage = originalStorage;
      }
    }
  });

  it('classifies trip availability, filters routes, and computes fleet metrics', () => {
    const sampleEvents = [
      {
        id: '1',
        organizerId: 'o1',
        organizerName: 'Dispatch',
        name: 'Morning Express #101',
        origin: 'Hyderabad',
        destination: 'Bengaluru',
        departureTime: null,
        capacity: 40,
        availableSeats: 25,
        activeHeldSeats: 5,
        confirmedSeats: 10,
        createdAt: '2026-12-02T10:00:00.000Z',
      },
      {
        id: '2',
        organizerId: 'o1',
        organizerName: 'Shuttle Ops',
        name: 'Airport Shuttle #204',
        origin: 'HITEC City',
        destination: 'Airport T1',
        departureTime: null,
        capacity: 20,
        availableSeats: 3,
        activeHeldSeats: 2,
        confirmedSeats: 15,
        createdAt: '2026-12-02T10:00:00.000Z',
      },
      {
        id: '3',
        organizerId: 'o2',
        organizerName: 'Night Coach',
        name: 'Sleeper #309',
        origin: 'Pune',
        destination: 'Mumbai',
        departureTime: null,
        capacity: 15,
        availableSeats: 0,
        activeHeldSeats: 0,
        confirmedSeats: 15,
        createdAt: '2026-12-02T10:00:00.000Z',
      },
    ];

    assert.equal(getTripAvailabilityState(sampleEvents[0]), 'available');
    assert.equal(getTripAvailabilityState(sampleEvents[1]), 'low');
    assert.equal(getTripAvailabilityState(sampleEvents[2]), 'sold-out');

    assert.equal(filterEvents(sampleEvents, '', 'all').length, 3);
    assert.equal(filterEvents(sampleEvents, 'airport', 'all').length, 1);
    assert.equal(filterEvents(sampleEvents, 'pune', 'sold-out').length, 1);
    assert.equal(filterEvents(sampleEvents, '', 'low').length, 1);

    const metrics = computeFleetMetrics(
      sampleEvents,
      [{ status: 'active' }, { status: 'expired' }],
      [{ status: 'confirmed' }, { status: 'cancelled' }]
    );
    assert.deepEqual(metrics, {
      totalTrips: 3,
      totalCapacity: 75,
      totalAvailable: 28,
      totalHeld: 7,
      totalConfirmed: 40,
      activeHoldCount: 1,
      confirmedBookingCount: 1,
    });

    assert.equal(formatSyncTime(null), 'Not synced');
    assert.notEqual(formatSyncTime(Date.now()), 'Not synced');
  });
});
