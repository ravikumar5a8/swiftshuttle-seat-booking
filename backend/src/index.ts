import 'dotenv/config';
import crypto from 'node:crypto';
import { createDatabase, Database } from './db/database.js';
import { createApp } from './app.js';
import { hashPassword } from './auth.js';
import { sweepAllExpiredHolds } from './services/bookingService.js';

async function seedDemoRoutes(db: Database): Promise<void> {
  if (process.env.SEED_DEMO === 'false') return;
  const countRes = await db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM events');
  if (Number(countRes.rows[0]?.count ?? 0) > 0) return;

  const organizerEmail = 'dispatch@swiftshuttle.demo';
  let orgRes = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
    organizerEmail,
  ]);

  let organizerId: string;
  if (orgRes.rowCount === 0) {
    organizerId = crypto.randomUUID();
    const passwordHash = await hashPassword('DemoDispatch123!');
    await db.query(
      'INSERT INTO users (id, name, email, password_hash) VALUES ($1, $2, $3, $4)',
      [organizerId, 'SwiftShuttle Dispatch', organizerEmail, passwordHash]
    );
  } else {
    organizerId = orgRes.rows[0].id;
  }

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
    await db.query(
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
}

async function start(): Promise<void> {
  const db = createDatabase();
  await db.migrate();
  await seedDemoRoutes(db);

  const app = createApp(db);
  const port = Number(process.env.PORT ?? 4000);

  const sweeperIntervalMs = Number(process.env.SWEEPER_INTERVAL_MS ?? 5000);
  const timer = setInterval(() => {
    sweepAllExpiredHolds(db).catch((err) => {
      console.error('Background hold sweeper error:', err);
    });
  }, sweeperIntervalMs);
  timer.unref();

  const server = app.listen(port, () => {
    console.log(
      `SwiftShuttle booking server listening on http://localhost:${port} (db=${db.driver})`
    );
  });

  const shutdown = async () => {
    clearInterval(timer);
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
