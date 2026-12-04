import crypto from 'node:crypto';
import { Database, DbClient } from '../db/database.js';
import { AppError, isPgErrorCode } from '../errors.js';

export interface EventSummary {
  id: string;
  organizerId: string;
  organizerName: string;
  name: string;
  origin: string;
  destination: string;
  coachType: string;
  departureTime: string | null;
  arrivalTime: string | null;
  priceInr: number | null;
  capacity: number;
  availableSeats: number;
  activeHeldSeats: number;
  confirmedSeats: number;
  createdAt: string;
}

export interface HoldRecord {
  id: string;
  eventId: string;
  userId: string;
  seats: number;
  status: 'active' | 'confirmed' | 'cancelled' | 'expired';
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface BookingRecord {
  id: string;
  eventId: string;
  holdId: string;
  userId: string;
  seats: number;
  status: 'confirmed' | 'cancelled';
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
}

interface HoldRow {
  id: string;
  event_id: string;
  user_id: string;
  seats: number;
  status: 'active' | 'confirmed' | 'cancelled' | 'expired';
  expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface BookingRow {
  id: string;
  event_id: string;
  hold_id: string;
  user_id: string;
  seats: number;
  status: 'confirmed' | 'cancelled';
  idempotency_key: string;
  created_at: Date | string;
  updated_at: Date | string;
  cancelled_at: Date | string | null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapHoldRow(row: HoldRow): HoldRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    seats: Number(row.seats),
    status: row.status,
    expiresAt: toIso(row.expires_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapBookingRow(row: BookingRow): BookingRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    holdId: row.hold_id,
    userId: row.user_id,
    seats: Number(row.seats),
    status: row.status,
    idempotencyKey: row.idempotency_key,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    cancelledAt: row.cancelled_at ? toIso(row.cancelled_at) : null,
  };
}

/**
 * Expires all stale active holds for a single event and returns their seats to
 * `events.remaining_seats`. Caller MUST already hold `FOR UPDATE` on the event row.
 */
async function expireStaleHoldsForEvent(
  tx: DbClient,
  eventId: string
): Promise<number> {
  const res = await tx.query<{ released_seats: number }>(
    `
    WITH expired AS (
      UPDATE holds
      SET status = 'expired', updated_at = NOW()
      WHERE event_id = $1
        AND status = 'active'
        AND expires_at <= NOW()
      RETURNING seats
    ),
    released AS (
      SELECT COALESCE(SUM(seats), 0)::int AS total_seats FROM expired
    ),
    updated_event AS (
      UPDATE events
      SET remaining_seats = remaining_seats + released.total_seats
      FROM released
      WHERE events.id = $1 AND released.total_seats > 0
      RETURNING events.remaining_seats
    )
    SELECT total_seats AS released_seats FROM released;
    `,
    [eventId]
  );
  return Number(res.rows[0]?.released_seats ?? 0);
}

/**
 * Background / pre-read sweeper that expires stale holds per-event using strict
 * lock ordering (events -> holds) so it never deadlocks with concurrent requests.
 */
export async function sweepAllExpiredHolds(db: Database): Promise<number> {
  const staleEvents = await db.query<{ event_id: string }>(
    `
    SELECT DISTINCT event_id
    FROM holds
    WHERE status = 'active' AND expires_at <= NOW()
    `
  );

  let totalReleased = 0;
  for (const row of staleEvents.rows) {
    const released = await db.withTransaction(async (tx) => {
      const ev = await tx.query<{ id: string }>(
        'SELECT id FROM events WHERE id = $1 FOR UPDATE',
        [row.event_id]
      );
      if (ev.rowCount === 0) return 0;
      return expireStaleHoldsForEvent(tx, row.event_id);
    });
    totalReleased += released;
  }
  return totalReleased;
}

export async function createEvent(
  db: Database,
  params: {
    organizerId: string;
    name: string;
    origin: string;
    destination: string;
    operatorName?: string;
    coachType?: string;
    departureTime: string | null;
    arrivalTime?: string | null;
    priceInr?: number;
    capacity: number;
  }
): Promise<EventSummary> {
  const id = crypto.randomUUID();
  const operatorName = (params.operatorName ?? '').trim();
  const coachType = (params.coachType ?? 'AC Seater').trim() || 'AC Seater';
  const arrivalTime = params.arrivalTime ?? null;
  const priceInr = Number.isInteger(params.priceInr) && (params.priceInr ?? 0) > 0
    ? Number(params.priceInr)
    : 0;

  const res = await db.query<{
    id: string;
    organizer_id: string;
    name: string;
    origin: string;
    destination: string;
    operator_name: string;
    coach_type: string;
    departure_time: Date | string | null;
    arrival_time: Date | string | null;
    price_inr: number;
    capacity: number;
    remaining_seats: number;
    created_at: Date | string;
  }>(
    `
    INSERT INTO events (
      id,
      organizer_id,
      name,
      origin,
      destination,
      operator_name,
      coach_type,
      departure_time,
      arrival_time,
      price_inr,
      capacity,
      remaining_seats
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
    RETURNING *
    `,
    [
      id,
      params.organizerId,
      params.name,
      params.origin,
      params.destination,
      operatorName,
      coachType,
      params.departureTime,
      arrivalTime,
      priceInr,
      params.capacity,
    ]
  );

  const orgRes = await db.query<{ name: string }>(
    'SELECT name FROM users WHERE id = $1',
    [params.organizerId]
  );

  const row = res.rows[0];
  return {
    id: row.id,
    organizerId: row.organizer_id,
    organizerName: row.operator_name || orgRes.rows[0]?.name || 'Organizer',
    name: row.name,
    origin: row.origin,
    destination: row.destination,
    coachType: row.coach_type || 'AC Seater',
    departureTime: row.departure_time ? toIso(row.departure_time) : null,
    arrivalTime: row.arrival_time ? toIso(row.arrival_time) : null,
    priceInr: Number(row.price_inr) > 0 ? Number(row.price_inr) : null,
    capacity: Number(row.capacity),
    availableSeats: Number(row.remaining_seats),
    activeHeldSeats: 0,
    confirmedSeats: 0,
    createdAt: toIso(row.created_at),
  };
}

export async function listEvents(db: Database): Promise<EventSummary[]> {
  await sweepAllExpiredHolds(db);

  const res = await db.query<{
    id: string;
    organizer_id: string;
    organizer_name: string;
    name: string;
    origin: string;
    destination: string;
    coach_type: string;
    departure_time: Date | string | null;
    arrival_time: Date | string | null;
    price_inr: number;
    capacity: number;
    remaining_seats: number;
    stale_unclaimed_seats: number;
    active_held_seats: number;
    confirmed_seats: number;
    created_at: Date | string;
  }>(
    `
    SELECT
      e.id,
      e.organizer_id,
      COALESCE(NULLIF(e.operator_name, ''), u.name) AS organizer_name,
      e.name,
      e.origin,
      e.destination,
      e.coach_type,
      e.departure_time,
      e.arrival_time,
      e.price_inr,
      e.capacity,
      e.remaining_seats,
      COALESCE((
        SELECT SUM(h.seats)::int
        FROM holds h
        WHERE h.event_id = e.id AND h.status = 'active' AND h.expires_at <= NOW()
      ), 0) AS stale_unclaimed_seats,
      COALESCE((
        SELECT SUM(h.seats)::int
        FROM holds h
        WHERE h.event_id = e.id AND h.status = 'active' AND h.expires_at > NOW()
      ), 0) AS active_held_seats,
      COALESCE((
        SELECT SUM(b.seats)::int
        FROM bookings b
        WHERE b.event_id = e.id AND b.status = 'confirmed'
      ), 0) AS confirmed_seats,
      e.created_at
    FROM events e
    JOIN users u ON u.id = e.organizer_id
    WHERE e.is_archived = FALSE
    ORDER BY e.created_at DESC
    `
  );

  return res.rows.map((r) => ({
    id: r.id,
    organizerId: r.organizer_id,
    organizerName: r.organizer_name,
    name: r.name,
    origin: r.origin,
    destination: r.destination,
    coachType: r.coach_type || 'AC Seater',
    departureTime: r.departure_time ? toIso(r.departure_time) : null,
    arrivalTime: r.arrival_time ? toIso(r.arrival_time) : null,
    priceInr: Number(r.price_inr) > 0 ? Number(r.price_inr) : null,
    capacity: Number(r.capacity),
    availableSeats: Number(r.remaining_seats) + Number(r.stale_unclaimed_seats),
    activeHeldSeats: Number(r.active_held_seats),
    confirmedSeats: Number(r.confirmed_seats),
    createdAt: toIso(r.created_at),
  }));
}

export async function getEventById(
  db: Database,
  eventId: string
): Promise<EventSummary> {
  return db.withTransaction(async (tx) => {
    const lockRes = await tx.query<{ id: string }>(
      'SELECT id FROM events WHERE id = $1 FOR UPDATE',
      [eventId]
    );
    if (lockRes.rowCount === 0) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
    }

    await expireStaleHoldsForEvent(tx, eventId);

    const res = await tx.query<{
      id: string;
      organizer_id: string;
      organizer_name: string;
      name: string;
      origin: string;
      destination: string;
      coach_type: string;
      departure_time: Date | string | null;
      arrival_time: Date | string | null;
      price_inr: number;
      capacity: number;
      remaining_seats: number;
      active_held_seats: number;
      confirmed_seats: number;
      created_at: Date | string;
    }>(
      `
      SELECT
        e.id,
        e.organizer_id,
        COALESCE(NULLIF(e.operator_name, ''), u.name) AS organizer_name,
        e.name,
        e.origin,
        e.destination,
        e.coach_type,
        e.departure_time,
        e.arrival_time,
        e.price_inr,
        e.capacity,
        e.remaining_seats,
        COALESCE((
          SELECT SUM(h.seats)::int
          FROM holds h
          WHERE h.event_id = e.id AND h.status = 'active'
        ), 0) AS active_held_seats,
        COALESCE((
          SELECT SUM(b.seats)::int
          FROM bookings b
          WHERE b.event_id = e.id AND b.status = 'confirmed'
        ), 0) AS confirmed_seats,
        e.created_at
      FROM events e
      JOIN users u ON u.id = e.organizer_id
      WHERE e.id = $1
      `,
      [eventId]
    );

    const r = res.rows[0];
    return {
      id: r.id,
      organizerId: r.organizer_id,
      organizerName: r.organizer_name,
      name: r.name,
      origin: r.origin,
      destination: r.destination,
      coachType: r.coach_type || 'AC Seater',
      departureTime: r.departure_time ? toIso(r.departure_time) : null,
      arrivalTime: r.arrival_time ? toIso(r.arrival_time) : null,
      priceInr: Number(r.price_inr) > 0 ? Number(r.price_inr) : null,
      capacity: Number(r.capacity),
      availableSeats: Number(r.remaining_seats),
      activeHeldSeats: Number(r.active_held_seats),
      confirmedSeats: Number(r.confirmed_seats),
      createdAt: toIso(r.created_at),
    };
  });
}

export async function createHold(
  db: Database,
  params: {
    eventId: string;
    userId: string;
    seats: number;
    ttlSeconds: number;
  }
): Promise<{ hold: HoldRecord; availableSeats: number }> {
  return db.withTransaction(async (tx) => {
    // 1. Acquire row-level lock on the event row to serialize capacity checks
    const ev = await tx.query<{ id: string; capacity: number; remaining_seats: number }>(
      'SELECT id, capacity, remaining_seats FROM events WHERE id = $1 FOR UPDATE',
      [params.eventId]
    );
    if (ev.rowCount === 0) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
    }

    // 2. Release any expired holds for this event inside the same transaction (G2)
    await expireStaleHoldsForEvent(tx, params.eventId);

    // 3. Database-enforced conditional UPDATE with rows-affected check (G1)
    const updatedEvent = await tx.query<{ remaining_seats: number }>(
      `
      UPDATE events
      SET remaining_seats = remaining_seats - $2
      WHERE id = $1 AND remaining_seats >= $2
      RETURNING remaining_seats
      `,
      [params.eventId, params.seats]
    );

    if (updatedEvent.rowCount === 0) {
      const current = await tx.query<{ remaining_seats: number }>(
        'SELECT remaining_seats FROM events WHERE id = $1',
        [params.eventId]
      );
      const avail = Number(current.rows[0]?.remaining_seats ?? 0);
      throw new AppError(
        409,
        'INSUFFICIENT_SEATS',
        `Only ${avail} seat(s) available, cannot hold ${params.seats}`
      );
    }

    const holdId = crypto.randomUUID();
    const holdRes = await tx.query<HoldRow>(
      `
      INSERT INTO holds (id, event_id, user_id, seats, status, expires_at)
      VALUES ($1, $2, $3, $4, 'active', NOW() + ($5 * INTERVAL '1 second'))
      RETURNING *
      `,
      [holdId, params.eventId, params.userId, params.seats, params.ttlSeconds]
    );

    return {
      hold: mapHoldRow(holdRes.rows[0]),
      availableSeats: Number(updatedEvent.rows[0].remaining_seats),
    };
  });
}

export async function confirmHold(
  db: Database,
  params: {
    holdId: string;
    userId: string;
    idempotencyKey: string;
  }
): Promise<{
  status: number;
  body: { booking: BookingRecord; hold: HoldRecord; replayed: boolean };
}> {
  try {
    return await db.withTransaction(async (tx) => {
      // Check hold metadata to find event_id for strict lock ordering (events -> holds)
      const holdMeta = await tx.query<{ id: string; event_id: string; user_id: string }>(
        'SELECT id, event_id, user_id FROM holds WHERE id = $1',
        [params.holdId]
      );
      if (holdMeta.rowCount === 0) {
        throw new AppError(404, 'HOLD_NOT_FOUND', 'Hold not found');
      }

      // Lock event first (same lock order as createHold / sweeper / cancel)
      await tx.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [
        holdMeta.rows[0].event_id,
      ]);

      // Expire stale holds for this event first (G2)
      await expireStaleHoldsForEvent(tx, holdMeta.rows[0].event_id);

      // Lock the hold row
      const holdRes = await tx.query<HoldRow>(
        'SELECT * FROM holds WHERE id = $1 FOR UPDATE',
        [params.holdId]
      );
      const hold = holdRes.rows[0];

      // Server-side ownership check (G4)
      if (hold.user_id !== params.userId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You are not authorized to confirm another user’s hold'
        );
      }

      // Idempotency check (G3)
      const existingIdem = await tx.query<{
        hold_id: string;
        response_status: number;
        response_body: { booking: BookingRecord; hold: HoldRecord };
      }>(
        `
        SELECT hold_id, response_status, response_body
        FROM idempotency_records
        WHERE user_id = $1 AND idempotency_key = $2
        FOR UPDATE
        `,
        [params.userId, params.idempotencyKey]
      );

      if (existingIdem.rowCount > 0) {
        const rec = existingIdem.rows[0];
        if (rec.hold_id !== params.holdId) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_CONFLICT',
            'Idempotency key has already been used for a different hold'
          );
        }
        return {
          status: rec.response_status,
          body: {
            ...rec.response_body,
            replayed: true,
          },
        };
      }

      if (hold.status === 'confirmed') {
        throw new AppError(
          409,
          'HOLD_ALREADY_CONFIRMED',
          'Hold has already been confirmed with a different idempotency key'
        );
      }
      if (hold.status === 'expired') {
        throw new AppError(
          410,
          'HOLD_EXPIRED',
          'Hold has expired and its seats were returned to inventory'
        );
      }
      if (hold.status === 'cancelled') {
        throw new AppError(
          409,
          'HOLD_CANCELLED',
          'Hold was cancelled and cannot be confirmed'
        );
      }

      const updatedHoldRes = await tx.query<HoldRow>(
        `
        UPDATE holds
        SET status = 'confirmed', updated_at = NOW()
        WHERE id = $1 AND status = 'active'
        RETURNING *
        `,
        [params.holdId]
      );
      if (updatedHoldRes.rowCount === 0) {
        throw new AppError(409, 'HOLD_STATE_CONFLICT', 'Hold is no longer active');
      }

      const bookingId = crypto.randomUUID();
      const bookingRes = await tx.query<BookingRow>(
        `
        INSERT INTO bookings (id, event_id, hold_id, user_id, seats, status, idempotency_key)
        VALUES ($1, $2, $3, $4, $5, 'confirmed', $6)
        RETURNING *
        `,
        [
          bookingId,
          hold.event_id,
          hold.id,
          params.userId,
          hold.seats,
          params.idempotencyKey,
        ]
      );

      const mappedBooking = mapBookingRow(bookingRes.rows[0]);
      const mappedHold = mapHoldRow(updatedHoldRes.rows[0]);
      const storedPayload = {
        booking: mappedBooking,
        hold: mappedHold,
      };

      await tx.query(
        `
        INSERT INTO idempotency_records (user_id, idempotency_key, hold_id, booking_id, response_status, response_body)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        `,
        [
          params.userId,
          params.idempotencyKey,
          hold.id,
          bookingId,
          201,
          JSON.stringify(storedPayload),
        ]
      );

      return {
        status: 201,
        body: {
          ...storedPayload,
          replayed: false,
        },
      };
    });
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      throw new AppError(
        409,
        'IDEMPOTENCY_KEY_CONFLICT',
        'Idempotency key or hold conflict detected'
      );
    }
    throw err;
  }
}

export async function cancelHold(
  db: Database,
  params: { holdId: string; userId: string }
): Promise<{ hold: HoldRecord; availableSeats: number }> {
  return db.withTransaction(async (tx) => {
    const holdMeta = await tx.query<{ id: string; event_id: string }>(
      'SELECT id, event_id FROM holds WHERE id = $1',
      [params.holdId]
    );
    if (holdMeta.rowCount === 0) {
      throw new AppError(404, 'HOLD_NOT_FOUND', 'Hold not found');
    }

    await tx.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [
      holdMeta.rows[0].event_id,
    ]);
    await expireStaleHoldsForEvent(tx, holdMeta.rows[0].event_id);

    const holdRes = await tx.query<HoldRow>(
      'SELECT * FROM holds WHERE id = $1 FOR UPDATE',
      [params.holdId]
    );
    const hold = holdRes.rows[0];

    // Server-side ownership check (G4)
    if (hold.user_id !== params.userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You are not authorized to cancel another user’s hold'
      );
    }

    if (hold.status === 'expired') {
      throw new AppError(
        409,
        'HOLD_EXPIRED',
        'Hold has already expired and its seats were returned'
      );
    }
    if (hold.status === 'cancelled') {
      throw new AppError(
        409,
        'HOLD_ALREADY_CANCELLED',
        'Hold is already cancelled'
      );
    }
    if (hold.status === 'confirmed') {
      throw new AppError(
        409,
        'HOLD_ALREADY_CONFIRMED',
        'Hold is already confirmed; cancel the booking instead'
      );
    }

    const updatedHold = await tx.query<HoldRow>(
      `
      UPDATE holds
      SET status = 'cancelled', updated_at = NOW()
      WHERE id = $1 AND status = 'active'
      RETURNING *
      `,
      [params.holdId]
    );
    if (updatedHold.rowCount === 0) {
      throw new AppError(409, 'HOLD_STATE_CONFLICT', 'Hold is no longer active');
    }

    const updatedEvent = await tx.query<{ remaining_seats: number }>(
      `
      UPDATE events
      SET remaining_seats = remaining_seats + $2
      WHERE id = $1
      RETURNING remaining_seats
      `,
      [hold.event_id, hold.seats]
    );

    return {
      hold: mapHoldRow(updatedHold.rows[0]),
      availableSeats: Number(updatedEvent.rows[0].remaining_seats),
    };
  });
}

export async function cancelBooking(
  db: Database,
  params: { bookingId: string; userId: string }
): Promise<{ booking: BookingRecord; availableSeats: number }> {
  return db.withTransaction(async (tx) => {
    const bookingMeta = await tx.query<{ id: string; event_id: string }>(
      'SELECT id, event_id FROM bookings WHERE id = $1',
      [params.bookingId]
    );
    if (bookingMeta.rowCount === 0) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    await tx.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [
      bookingMeta.rows[0].event_id,
    ]);
    await expireStaleHoldsForEvent(tx, bookingMeta.rows[0].event_id);

    const bookingRes = await tx.query<BookingRow>(
      'SELECT * FROM bookings WHERE id = $1 FOR UPDATE',
      [params.bookingId]
    );
    const booking = bookingRes.rows[0];

    // Server-side ownership check (G4)
    if (booking.user_id !== params.userId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You are not authorized to cancel another user’s booking'
      );
    }

    if (booking.status === 'cancelled') {
      throw new AppError(
        409,
        'BOOKING_ALREADY_CANCELLED',
        'Booking is already cancelled'
      );
    }

    const updatedBooking = await tx.query<BookingRow>(
      `
      UPDATE bookings
      SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND status = 'confirmed'
      RETURNING *
      `,
      [params.bookingId]
    );
    if (updatedBooking.rowCount === 0) {
      throw new AppError(
        409,
        'BOOKING_STATE_CONFLICT',
        'Booking is no longer confirmed'
      );
    }

    const updatedEvent = await tx.query<{ remaining_seats: number }>(
      `
      UPDATE events
      SET remaining_seats = remaining_seats + $2
      WHERE id = $1
      RETURNING remaining_seats
      `,
      [booking.event_id, booking.seats]
    );

    return {
      booking: mapBookingRow(updatedBooking.rows[0]),
      availableSeats: Number(updatedEvent.rows[0].remaining_seats),
    };
  });
}

export async function getMyBookings(
  db: Database,
  userId: string
): Promise<{
  holds: Array<
    HoldRecord & {
      eventName: string;
      origin: string;
      destination: string;
      departureTime: string | null;
    }
  >;
  bookings: Array<
    BookingRecord & {
      eventName: string;
      origin: string;
      destination: string;
      departureTime: string | null;
    }
  >;
}> {
  await sweepAllExpiredHolds(db);

  const holdsRes = await db.query<
    HoldRow & {
      event_name: string;
      origin: string;
      destination: string;
      departure_time: Date | string | null;
    }
  >(
    `
    SELECT h.*, e.name AS event_name, e.origin, e.destination, e.departure_time
    FROM holds h
    JOIN events e ON e.id = h.event_id
    WHERE h.user_id = $1
    ORDER BY h.created_at DESC
    `,
    [userId]
  );

  const bookingsRes = await db.query<
    BookingRow & {
      event_name: string;
      origin: string;
      destination: string;
      departure_time: Date | string | null;
    }
  >(
    `
    SELECT b.*, e.name AS event_name, e.origin, e.destination, e.departure_time
    FROM bookings b
    JOIN events e ON e.id = b.event_id
    WHERE b.user_id = $1
    ORDER BY b.created_at DESC
    `,
    [userId]
  );

  return {
    holds: holdsRes.rows.map((r) => ({
      ...mapHoldRow(r),
      eventName: r.event_name,
      origin: r.origin,
      destination: r.destination,
      departureTime: r.departure_time ? toIso(r.departure_time) : null,
    })),
    bookings: bookingsRes.rows.map((r) => ({
      ...mapBookingRow(r),
      eventName: r.event_name,
      origin: r.origin,
      destination: r.destination,
      departureTime: r.departure_time ? toIso(r.departure_time) : null,
    })),
  };
}
