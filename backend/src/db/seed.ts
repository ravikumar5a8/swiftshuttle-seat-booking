import crypto from 'node:crypto';
import { Database } from './database.js';
import { hashPassword } from '../auth.js';

/**
 * Seeds initial demo bus routes if the events table is empty.
 * Uses a transaction and advisory lock on PostgreSQL so concurrent startups
 * cannot insert duplicate demo routes.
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
      'SELECT COUNT(*)::text AS count FROM events'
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
    const demoTrips = [
      {
        name: 'Morning Express #101',
        origin: 'Hyderabad Central',
        destination: 'Bengaluru Majestic',
        departureTime: new Date(now + 4 * 3600 * 1000).toISOString(),
        capacity: 40,
      },
      {
        name: 'Campus Tech Shuttle #204',
        origin: 'HITEC City Hub',
        destination: 'Airport Terminal 1',
        departureTime: new Date(now + 2 * 3600 * 1000).toISOString(),
        capacity: 18,
      },
      {
        name: 'Night Sleeper Coach #309',
        origin: 'Pune Shivajinagar',
        destination: 'Mumbai Dadar',
        departureTime: new Date(now + 8 * 3600 * 1000).toISOString(),
        capacity: 24,
      },
    ];

    for (const trip of demoTrips) {
      await tx.query(
        `
        INSERT INTO events (id, organizer_id, name, origin, destination, departure_time, capacity, remaining_seats)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
        `,
        [
          crypto.randomUUID(),
          organizerId,
          trip.name,
          trip.origin,
          trip.destination,
          trip.departureTime,
          trip.capacity,
        ]
      );
    }

    return true;
  });
}
