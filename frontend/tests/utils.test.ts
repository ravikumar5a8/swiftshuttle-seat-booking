import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoachSeatLayout,
  cleanupResolvedIdempotencyKeys,
  computeFleetMetrics,
  filterEvents,
  filterTrips,
  formatCountdown,
  formatDuration,
  formatFareInr,
  formatSyncTime,
  getOrCreateIdempotencyKey,
  getRememberedSeatLabels,
  getTripAvailabilityState,
  IDEM_KEY_PREFIX,
  mergeConfirmedBooking,
  parseDepartureTimeToIso,
  parseRequestedSeats,
  rememberSeatLabels,
  SEATS_KEY_PREFIX,
  sortTrips,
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

  it('persists idempotency keys & seat labels per active hold and cleans up resolved holds', () => {
    const storage = createMemoryStorage();
    const k1 = getOrCreateIdempotencyKey('hold-1', storage);
    const k1Again = getOrCreateIdempotencyKey('hold-1', storage);
    const k2 = getOrCreateIdempotencyKey('hold-2', storage);

    assert.equal(k1, k1Again);
    assert.notEqual(k1, k2);
    assert.equal(storage.store.has(`${IDEM_KEY_PREFIX}hold-1`), true);
    assert.equal(storage.store.has(`${IDEM_KEY_PREFIX}hold-2`), true);

    rememberSeatLabels('hold-1', ['1A', '1B'], storage);
    rememberSeatLabels('hold-2', ['2C'], storage);
    assert.deepEqual(getRememberedSeatLabels('hold-1', storage), ['1A', '1B']);

    const removed = cleanupResolvedIdempotencyKeys(
      [
        { id: 'hold-1', status: 'confirmed' },
        { id: 'hold-2', status: 'expired' },
      ],
      storage
    );

    assert.equal(removed, 2);
    assert.equal(storage.store.has(`${IDEM_KEY_PREFIX}hold-1`), false);
    assert.equal(storage.store.has(`${SEATS_KEY_PREFIX}hold-1`), true);
    assert.equal(storage.store.has(`${SEATS_KEY_PREFIX}hold-2`), false);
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

  it('builds coach seat layout from live inventory and supports trip filtering and sorting', () => {
    const sampleEvents = [
      {
        id: '1',
        organizerId: 'o1',
        organizerName: 'Dispatch',
        name: 'Morning Express #101',
        origin: 'Hyderabad',
        destination: 'Bengaluru',
        coachType: 'AC Seater',
        departureTime: '2026-12-05T08:00:00.000Z',
        arrivalTime: '2026-12-05T13:30:00.000Z',
        priceInr: 650,
        capacity: 12,
        availableSeats: 7,
        activeHeldSeats: 2,
        confirmedSeats: 3,
        createdAt: '2026-12-02T10:00:00.000Z',
      },
      {
        id: '2',
        organizerId: 'o1',
        organizerName: 'Shuttle Ops',
        name: 'Airport Shuttle #204',
        origin: 'HITEC City',
        destination: 'Airport T1',
        coachType: 'AC Seater',
        departureTime: '2026-12-04T14:00:00.000Z',
        arrivalTime: null,
        priceInr: null,
        capacity: 20,
        availableSeats: 3,
        activeHeldSeats: 2,
        confirmedSeats: 15,
        createdAt: '2026-12-03T10:00:00.000Z',
      },
      {
        id: '3',
        organizerId: 'o2',
        organizerName: 'Night Coach',
        name: 'Sleeper #309',
        origin: 'Pune',
        destination: 'Mumbai',
        coachType: 'AC Sleeper',
        departureTime: null,
        arrivalTime: null,
        priceInr: 980,
        capacity: 15,
        availableSeats: 0,
        activeHeldSeats: 0,
        confirmedSeats: 15,
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ];

    const layout = buildCoachSeatLayout(sampleEvents[0]);
    assert.equal(layout.isPreviewCapped, false);
    assert.equal(layout.seats.length, 12);
    assert.equal(layout.seats.filter((s) => s.state === 'booked').length, 3);
    assert.equal(layout.seats.filter((s) => s.state === 'held').length, 2);
    assert.equal(layout.seats.filter((s) => s.state === 'available').length, 7);
    assert.equal(layout.seats[0].label, '1A');
    assert.equal(layout.seats[11].label, '3D');

    const cappedLayout = buildCoachSeatLayout({
      capacity: 500,
      availableSeats: 100,
      activeHeldSeats: 50,
      confirmedSeats: 350,
    });
    assert.equal(cappedLayout.isPreviewCapped, true);
    assert.equal(cappedLayout.seats.length, 80);
    assert.ok(cappedLayout.seats.some((s) => s.state === 'available'));

    assert.equal(getTripAvailabilityState(sampleEvents[0]), 'available');
    assert.equal(getTripAvailabilityState(sampleEvents[1]), 'low');
    assert.equal(getTripAvailabilityState(sampleEvents[2]), 'sold-out');

    assert.equal(filterEvents(sampleEvents, '', 'all').length, 3);
    assert.equal(
      filterTrips(sampleEvents, { origin: 'hydera', destination: 'bengal' }).length,
      1
    );
    assert.equal(filterTrips(sampleEvents, { availability: 'sold-out' }).length, 1);

    const byAvailability = sortTrips(sampleEvents, 'availability');
    assert.equal(byAvailability[0].id, '1');

    const byDeparture = sortTrips(sampleEvents, 'departure');
    assert.equal(byDeparture[0].id, '2');
    assert.equal(byDeparture[2].id, '3');

    const metrics = computeFleetMetrics(
      sampleEvents,
      [{ status: 'active' }, { status: 'expired' }],
      [{ status: 'confirmed' }, { status: 'cancelled' }]
    );
    assert.equal(metrics.activeHoldCount, 1);
    assert.equal(metrics.confirmedBookingCount, 1);

    assert.equal(formatSyncTime(null), 'Not synced');
    assert.equal(
      formatDuration('2026-12-05T08:00:00.000Z', '2026-12-05T13:30:00.000Z'),
      '5h 30m'
    );
    assert.equal(formatDuration('2026-12-05T08:00:00.000Z', null), null);
    assert.equal(formatFareInr(0), null);
    assert.equal(formatFareInr(null), null);
    assert.equal(formatFareInr(1290), '₹1,290');
  });

  it('merges confirmed booking into state immediately and keeps expired holds separate from confirmed bookings', () => {
    const events = [
      {
        id: 'ev-1',
        organizerId: 'org-1',
        organizerName: 'Dispatch',
        name: 'Morning Express #101',
        origin: 'Hyderabad',
        destination: 'Bengaluru',
        coachType: 'AC Seater',
        departureTime: '2026-12-05T08:00:00.000Z',
        arrivalTime: '2026-12-05T13:30:00.000Z',
        priceInr: 650,
        capacity: 40,
        availableSeats: 38,
        activeHeldSeats: 2,
        confirmedSeats: 0,
        createdAt: '2026-12-02T10:00:00.000Z',
      },
    ];

    const initialHolds = [
      {
        id: 'hold-active',
        eventId: 'ev-1',
        userId: 'user-1',
        seats: 2,
        status: 'active' as const,
        expiresAt: '2026-12-05T08:02:00.000Z',
        createdAt: '2026-12-05T08:00:00.000Z',
        updatedAt: '2026-12-05T08:00:00.000Z',
        eventName: 'Morning Express #101',
        origin: 'Hyderabad',
        destination: 'Bengaluru',
        departureTime: '2026-12-05T08:00:00.000Z',
      },
      {
        id: 'hold-expired',
        eventId: 'ev-1',
        userId: 'user-1',
        seats: 1,
        status: 'expired' as const,
        expiresAt: '2026-12-04T08:00:00.000Z',
        createdAt: '2026-12-04T07:58:00.000Z',
        updatedAt: '2026-12-04T08:00:00.000Z',
        eventName: 'Morning Express #101',
        origin: 'Hyderabad',
        destination: 'Bengaluru',
        departureTime: '2026-12-05T08:00:00.000Z',
      },
    ];

    const merged = mergeConfirmedBooking(initialHolds, [], events, {
      booking: {
        id: 'booking-1',
        eventId: 'ev-1',
        holdId: 'hold-active',
        userId: 'user-1',
        seats: 2,
        status: 'confirmed',
        idempotencyKey: 'idem-1',
        createdAt: '2026-12-05T08:01:00.000Z',
        updatedAt: '2026-12-05T08:01:00.000Z',
        cancelledAt: null,
      },
      hold: {
        id: 'hold-active',
        eventId: 'ev-1',
        userId: 'user-1',
        seats: 2,
        status: 'confirmed',
        expiresAt: '2026-12-05T08:02:00.000Z',
        createdAt: '2026-12-05T08:00:00.000Z',
        updatedAt: '2026-12-05T08:01:00.000Z',
      },
    });

    const confirmedBookings = merged.bookings.filter((b) => b.status === 'confirmed');
    const activeHolds = merged.holds.filter((h) => h.status === 'active');
    const historyHolds = merged.holds.filter(
      (h) => h.status !== 'active' && h.status !== 'confirmed'
    );

    assert.equal(confirmedBookings.length, 1);
    assert.equal(confirmedBookings[0].id, 'booking-1');
    assert.equal(confirmedBookings[0].eventName, 'Morning Express #101');
    assert.equal(activeHolds.length, 0);
    assert.equal(historyHolds.length, 1);
    assert.equal(historyHolds[0].id, 'hold-expired');
  });
});
