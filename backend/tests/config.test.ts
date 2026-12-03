import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getServerConfig,
  isNeonConnectionString,
  parseCorsOrigins,
  parsePositiveIntEnv,
  parseSweeperIntervalMs,
  resolvePostgresSsl,
} from '../src/config.js';

describe('Backend Configuration & Neon Helpers', () => {
  it('parses positive integer env vars safely and rejects invalid values', () => {
    assert.equal(parsePositiveIntEnv(undefined, 120, 1, 600, 'TTL'), 120);
    assert.equal(parsePositiveIntEnv('', 120, 1, 600, 'TTL'), 120);
    assert.equal(parsePositiveIntEnv('  45  ', 120, 1, 600, 'TTL'), 45);

    for (const bad of ['0', '-5', '12.5', 'abc', '601', '10ms']) {
      assert.throws(() => parsePositiveIntEnv(bad, 120, 1, 600, 'TTL'));
    }
  });

  it('detects Neon URLs and configures scale-to-zero friendly sweeper defaults', () => {
    const neonUrl =
      'postgresql://user:pass@ep-cool-wind-1234.us-east-2.aws.neon.tech/neondb?sslmode=require';
    const localUrl = 'postgresql://postgres:pass@localhost:5432/seat_booking';

    assert.equal(isNeonConnectionString(neonUrl), true);
    assert.equal(isNeonConnectionString(localUrl), false);

    assert.equal(parseSweeperIntervalMs(undefined, neonUrl), 0);
    assert.equal(parseSweeperIntervalMs(undefined, localUrl), 5000);
    assert.equal(parseSweeperIntervalMs('0', localUrl), 0);
    assert.equal(parseSweeperIntervalMs('off', localUrl), 0);
    assert.equal(parseSweeperIntervalMs('10000', neonUrl), 10000);
    assert.throws(() => parseSweeperIntervalMs('100', localUrl));
  });

  it('resolves PostgreSQL SSL options safely for Neon, local, and custom sslmode', () => {
    assert.deepEqual(
      resolvePostgresSsl(
        'postgresql://u:p@ep-abc.us-east-1.aws.neon.tech/neondb?sslmode=require'
      ),
      { rejectUnauthorized: true }
    );
    assert.equal(
      resolvePostgresSsl('postgresql://u:p@localhost:5432/swiftshuttle'),
      false
    );
    assert.equal(
      resolvePostgresSsl('postgresql://u:p@postgres:5432/swiftshuttle'),
      false
    );
    assert.equal(
      resolvePostgresSsl('postgresql://u:p@db.example.com:5432/app?sslmode=disable'),
      false
    );
    assert.deepEqual(
      resolvePostgresSsl('postgresql://u:p@db.example.com:5432/app?sslmode=no-verify'),
      { rejectUnauthorized: false }
    );
  });

  it('parses CORS origins and full server config cleanly', () => {
    assert.equal(parseCorsOrigins(undefined), '*');
    assert.equal(parseCorsOrigins(' * '), '*');
    assert.deepEqual(
      parseCorsOrigins('https://app.example.com, http://localhost:5173'),
      ['https://app.example.com', 'http://localhost:5173']
    );

    const cfg = getServerConfig({
      PORT: '4100',
      DEFAULT_HOLD_TTL_SECONDS: '90',
      DATABASE_URL: 'postgresql://u:p@ep-test.aws.neon.tech/neondb?sslmode=require',
      CORS_ORIGIN: 'https://swiftshuttle.example.com',
    });
    assert.equal(cfg.port, 4100);
    assert.equal(cfg.defaultHoldTtlSeconds, 90);
    assert.equal(cfg.sweeperIntervalMs, 0);
    assert.deepEqual(cfg.corsOrigins, ['https://swiftshuttle.example.com']);
  });
});
