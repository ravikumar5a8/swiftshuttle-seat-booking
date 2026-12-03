import { getServerConfig, loadBackendEnv } from './config.js';
import { createDatabase } from './db/database.js';
import { seedDemoRoutes } from './db/seed.js';
import { createApp } from './app.js';
import { sweepAllExpiredHolds } from './services/bookingService.js';

loadBackendEnv();

async function start(): Promise<void> {
  const config = getServerConfig();
  const db = createDatabase();
  await db.migrate();
  await seedDemoRoutes(db);

  const app = createApp(db, {
    corsOrigins: config.corsOrigins,
    defaultHoldTtlSeconds: config.defaultHoldTtlSeconds,
  });

  let timer: NodeJS.Timeout | undefined;
  if (config.sweeperIntervalMs > 0) {
    timer = setInterval(() => {
      sweepAllExpiredHolds(db).catch((err) => {
        console.error('Background hold sweeper error:', err);
      });
    }, config.sweeperIntervalMs);
    timer.unref();
  }

  const server = app.listen(config.port, () => {
    const sweeperStatus =
      config.sweeperIntervalMs > 0
        ? `${config.sweeperIntervalMs}ms`
        : 'lazy-only';
    console.log(
      `SwiftShuttle booking server listening on http://localhost:${config.port} (db=${db.driver}, sweeper=${sweeperStatus})`
    );
  });

  const shutdown = async () => {
    if (timer) clearInterval(timer);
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
