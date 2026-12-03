import { loadBackendEnv } from '../config.js';
import { createDatabase } from './database.js';

loadBackendEnv();

async function main() {
  const migrationUrl =
    process.env.DIRECT_DATABASE_URL?.trim() || process.env.DATABASE_URL;
  const db = createDatabase({ databaseUrl: migrationUrl });
  try {
    await db.migrate();
    console.log(`Migrations applied successfully using driver=${db.driver}`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
