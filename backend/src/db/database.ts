
import { Pool, PoolClient, QueryResultRow } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isNeonConnectionString,
  parsePositiveIntEnv,
  resolvePostgresSsl,
} from '../config.js';

export interface QueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
}

export interface Database {
  readonly driver: 'postgres' | 'pglite';
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
  withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T>;
  migrate(): Promise<void>;
  close(): Promise<void>;
}

// Normalize PostgreSQL query results.
// Multiple SQL statements can return an array of results.
function normalizePgResult<T extends QueryResultRow>(
  result: unknown
): QueryResult<T> {
  const results = Array.isArray(result) ? result : [result];

  const last = results[results.length - 1] as
    | { rows?: T[]; rowCount?: number | null }
    | undefined;

  const rows = last?.rows ?? [];

  return {
    rows,
    rowCount: last?.rowCount ?? rows.length,
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

async function runMigrations(db: Database): Promise<void> {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  for (const file of files) {
    const existing = await db.query<{ version: string }>(
      'SELECT version FROM schema_migrations WHERE version = $1',
      [file]
    );

    if (existing.rowCount > 0) continue;

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');

    await db.withTransaction(async (tx) => {
      await tx.query(sql);

      await tx.query(
        'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
        [file]
      );
    });
  }
}

class PostgresDatabase implements Database {
  readonly driver = 'postgres' as const;
  private pool: Pool;

  constructor(connectionString: string) {
    const isNeon = isNeonConnectionString(connectionString);

    const max = parsePositiveIntEnv(
      process.env.PG_POOL_MAX,
      isNeon ? 10 : 20,
      1,
      100,
      'PG_POOL_MAX'
    );

    this.pool = new Pool({
      connectionString,
      max,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: resolvePostgresSsl(connectionString),
    });

    // Prevent idle disconnects from crashing Node.
    this.pool.on('error', (err) => {
      console.error('PostgreSQL pool idle client error:', err.message);
    });
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>> {
    const res = await this.pool.query<T>(text, params);
    return normalizePgResult<T>(res);
  }

  async withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
    const client: PoolClient = await this.pool.connect();

    try {
      await client.query('BEGIN');

      const wrapped: DbClient = {
        async query<R extends QueryResultRow = QueryResultRow>(
          text: string,
          params?: unknown[]
        ): Promise<QueryResult<R>> {
          const res = await client.query<R>(text, params);
          return normalizePgResult<R>(res);
        },
      };

      const result = await fn(wrapped);

      await client.query('COMMIT');

      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async migrate(): Promise<void> {
    await runMigrations(this);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

class PGliteDatabase implements Database {
  readonly driver = 'pglite' as const;
  private pg: PGlite;

  constructor(dataDir?: string) {
    if (dataDir && dataDir !== ':memory:') {
      fs.mkdirSync(dataDir, { recursive: true });
      this.pg = new PGlite(dataDir);
    } else {
      this.pg = new PGlite();
    }
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>> {
    if (
      (!params || params.length === 0) &&
      text.includes(';') &&
      /^\s*(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|BEGIN|COMMIT)/i.test(text)
    ) {
      const results = await this.pg.exec(text);
      const last = results[results.length - 1];

      return {
        rows: (last?.rows ?? []) as T[],
        rowCount: last?.affectedRows ?? last?.rows?.length ?? 0,
      };
    }

    const res = await this.pg.query<T>(text, params);

    return {
      rows: res.rows,
      rowCount: res.rows.length > 0
        ? res.rows.length
        : (res.affectedRows ?? 0),
    };
  }

  async withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
    return this.pg.transaction(async (tx) => {
      const wrapped: DbClient = {
        async query<R extends QueryResultRow = QueryResultRow>(
          text: string,
          params?: unknown[]
        ): Promise<QueryResult<R>> {
          if (
            (!params || params.length === 0) &&
            text.includes(';') &&
            !text.trim().toUpperCase().startsWith('SELECT')
          ) {
            const results = await tx.exec(text);
            const last = results[results.length - 1];
            const lastRows = (last?.rows ?? []) as R[];

            return {
              rows: lastRows,
              rowCount:
                lastRows.length > 0
                  ? lastRows.length
                  : (last?.affectedRows ?? 0),
            };
          }

          const res = await tx.query<R>(text, params);

          return {
            rows: res.rows,
            rowCount:
              res.rows.length > 0
                ? res.rows.length
                : (res.affectedRows ?? 0),
          };
        },
      };

      return fn(wrapped);
    });
  }

  async migrate(): Promise<void> {
    await runMigrations(this);
  }

  async close(): Promise<void> {
    await this.pg.close();
  }
}

export function createDatabase(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
}): Database {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL;

  if (databaseUrl && databaseUrl.trim().length > 0) {
    return new PostgresDatabase(databaseUrl.trim());
  }

  const pgliteDir =
    options?.pgliteDir ??
    process.env.PGLITE_DATA_DIR ??
    path.resolve(__dirname, '../../data/pgdata');

  return new PGliteDatabase(pgliteDir);
}
