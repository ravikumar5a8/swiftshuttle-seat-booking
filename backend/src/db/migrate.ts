import 'dotenv/config';
import { createDatabase } from './database.js';

async function main() {
  const db = createDatabase();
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
