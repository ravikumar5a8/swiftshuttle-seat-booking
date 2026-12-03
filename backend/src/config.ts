import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Loads `backend/.env` relative to the backend package root regardless of cwd.
 * Does not override environment variables that are already set.
 */
export function loadBackendEnv(): void {
  const backendEnvPath = path.resolve(__dirname, '../.env');
  if (fs.existsSync(backendEnvPath)) {
    dotenv.config({ path: backendEnvPath });
  } else {
    dotenv.config();
  }
}

export function parsePositiveIntEnv(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string
): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function isNeonConnectionString(connectionString: string | undefined): boolean {
  if (!connectionString) return false;
  return /neon\.tech/i.test(connectionString);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres', 'db']);

export function resolvePostgresSsl(
  connectionString: string,
  sslRejectUnauthorizedEnv = process.env.PG_SSL_REJECT_UNAUTHORIZED
): false | { rejectUnauthorized: boolean } {
  let hostname = '';
  let sslmode = '';

  try {
    const parsed = new URL(connectionString);
    hostname = parsed.hostname.toLowerCase();
    sslmode = (parsed.searchParams.get('sslmode') ?? '').toLowerCase();
  } catch {
    const lower = connectionString.toLowerCase();
    if (lower.includes('sslmode=disable')) sslmode = 'disable';
    else if (lower.includes('sslmode=no-verify')) sslmode = 'no-verify';
    else if (lower.includes('sslmode=verify-full')) sslmode = 'verify-full';
    else if (lower.includes('sslmode=verify-ca')) sslmode = 'verify-ca';
    else if (lower.includes('sslmode=require')) sslmode = 'require';
  }

  if (sslmode === 'disable') {
    return false;
  }

  if (sslRejectUnauthorizedEnv === 'false' || sslmode === 'no-verify') {
    return { rejectUnauthorized: false };
  }

  if (sslRejectUnauthorizedEnv === 'true') {
    return { rejectUnauthorized: true };
  }

  if (
    sslmode === 'verify-ca' ||
    sslmode === 'verify-full' ||
    isNeonConnectionString(connectionString)
  ) {
    return { rejectUnauthorized: true };
  }

  if (!sslmode && (LOCAL_HOSTS.has(hostname) || connectionString.includes('localhost') || connectionString.includes('127.0.0.1'))) {
    return false;
  }

  return { rejectUnauthorized: false };
}

export function parseSweeperIntervalMs(
  raw: string | undefined,
  databaseUrl?: string
): number {
  if (raw === undefined || raw.trim() === '') {
    // Default to lazy-only expiry on Neon so compute can scale to zero when idle.
    return isNeonConnectionString(databaseUrl) ? 0 : 5000;
  }
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '0' || trimmed === 'false' || trimmed === 'off') {
    return 0;
  }
  return parsePositiveIntEnv(trimmed, 5000, 500, 3_600_000, 'SWEEPER_INTERVAL_MS');
}

export function parseCorsOrigins(raw: string | undefined): string[] | '*' {
  if (!raw || raw.trim() === '' || raw.trim() === '*') {
    return '*';
  }
  const origins = raw
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
  return origins.length > 0 ? origins : '*';
}

export interface ServerConfig {
  port: number;
  defaultHoldTtlSeconds: number;
  sweeperIntervalMs: number;
  corsOrigins: string[] | '*';
}

export function getServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    port: parsePositiveIntEnv(env.PORT, 4000, 1, 65535, 'PORT'),
    defaultHoldTtlSeconds: parsePositiveIntEnv(
      env.DEFAULT_HOLD_TTL_SECONDS,
      120,
      1,
      600,
      'DEFAULT_HOLD_TTL_SECONDS'
    ),
    sweeperIntervalMs: parseSweeperIntervalMs(env.SWEEPER_INTERVAL_MS, env.DATABASE_URL),
    corsOrigins: parseCorsOrigins(env.CORS_ORIGIN),
  };
}
