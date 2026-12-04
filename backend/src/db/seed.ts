import crypto from 'node:crypto';
import { Database } from './database.js';
import { hashPassword } from '../auth.js';

export interface SampleRouteDefinition {
  name: string;
  origin: string;
  destination: string;
  operatorName: string;
  coachType: string;
  capacity: number;
  priceInr: number;
  departureOffsetHours: number;
  durationHours: number;
}

export const SAMPLE_INTERCITY_ROUTES: ReadonlyArray<SampleRouteDefinition> = [
  {
    name: 'Hyderabad – Vijayawada Express',
    origin: 'Hyderabad MGBS',
    destination: 'Vijayawada PNBS',
    operatorName: 'SwiftShuttle Intercity',
    coachType: 'AC Seater',
    capacity: 40,
    priceInr: 650,
    departureOffsetHours: 3,
    durationHours: 5.5,
  },
  {
    name: 'Hyderabad – Bengaluru Intercity',
    origin: 'Hyderabad Central',
    destination: 'Bengaluru Majestic',
    operatorName: 'SwiftShuttle Premier',
    coachType: 'Volvo-Style Multi-Axle AC',
    capacity: 36,
    priceInr: 1290,
    departureOffsetHours: 5,
    durationHours: 9.25,
  },
  {
    name: 'Vijayawada – Chennai Express',
    origin: 'Vijayawada PNBS',
    destination: 'Chennai Koyambedu',
    operatorName: 'Coastal Link Coaches',
    coachType: 'AC Sleeper',
    capacity: 30,
    priceInr: 980,
    departureOffsetHours: 6,
    durationHours: 7.75,
  },
  {
    name: 'Kadapa – Hyderabad Superfast',
    origin: 'Kadapa Old Bus Stand',
    destination: 'Hyderabad MGBS',
    operatorName: 'Rayalaseema Coach Lines',
    coachType: 'AC Seater',
    capacity: 40,
    priceInr: 740,
    departureOffsetHours: 4,
    durationHours: 7,
  },
  {
    name: 'Warangal – Hyderabad Intercity',
    origin: 'Warangal Hanamkonda',
    destination: 'Hyderabad Uppal',
    operatorName: 'Deccan Express Shuttle',
    coachType: 'AC Seater',
    capacity: 28,
    priceInr: 320,
    departureOffsetHours: 2,
    durationHours: 2.75,
  },
  {
    name: 'Tirupati – Bengaluru Express',
    origin: 'Tirupati Central',
    destination: 'Bengaluru Kempegowda',
    operatorName: 'Southern Star Transit',
    coachType: 'Volvo-Style AC Seater',
    capacity: 36,
    priceInr: 590,
    departureOffsetHours: 4.5,
    durationHours: 5,
  },
];

/**
 * Idempotently seeds realistic sample intercity routes when no active
 * (non-archived) routes exist. Uses a transaction and advisory lock on
 * PostgreSQL so concurrent startups never create duplicate routes.
 */
export async function seedDemoRoutes(db: Database): Promise<boolean> {
  if (process.env.SEED_DEMO === 'false') return false;

  const organizerEmail = 'dispatch@swiftshuttle.demo';
  const passwordHash = await hashPassword('DemoDispatch123!');

  return db.withTransaction(async (tx) => {
    if (db.driver === 'postgres') {
      await tx.query('SELECT pg_advisory_xact_lock(74219011)');
    }

    const countRes = await tx.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM events WHERE is_archived = FALSE'
    );
    if (Number(countRes.rows[0]?.count ?? 0) > 0) {
      return false;
    }

    await tx.query(
      `
      INSERT INTO users (id, name, email, password_hash)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (email) DO NOTHING
      `,
      [crypto.randomUUID(), 'SwiftShuttle Dispatch', organizerEmail, passwordHash]
    );

    const orgRes = await tx.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      [organizerEmail]
    );
    const organizerId = orgRes.rows[0].id;

    const now = Date.now();
    for (const trip of SAMPLE_INTERCITY_ROUTES) {
      const existing = await tx.query<{ id: string }>(
        'SELECT id FROM events WHERE name = $1 AND is_archived = FALSE',
        [trip.name]
      );
      if (existing.rowCount > 0) continue;

      const departureTime = new Date(
        now + trip.departureOffsetHours * 3600 * 1000
      ).toISOString();
      const arrivalTime = new Date(
        now + (trip.departureOffsetHours + trip.durationHours) * 3600 * 1000
      ).toISOString();

      await tx.query(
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
          is_archived,
          capacity,
          remaining_seats
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE, $11, $11)
        `,
        [
          crypto.randomUUID(),
          organizerId,
          trip.name,
          trip.origin,
          trip.destination,
          trip.operatorName,
          trip.coachType,
          departureTime,
          arrivalTime,
          trip.priceInr,
          trip.capacity,
        ]
      );
    }

    return true;
  });
}
