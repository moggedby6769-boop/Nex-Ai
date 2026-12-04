/**
 * PostgreSQL connection primitives for the staged NEX migration.
 *
 * This module is deliberately NOT imported by server.ts yet. The live app
 * continues using SQLite until every route and background task has been
 * migrated and verified.
 */
import { Pool, type PoolClient, types } from 'pg';
import { POSTGRES_SCHEMA_SQL } from './postgres-schema.ts';

// PostgreSQL returns BIGINT as strings by default. NEX currently models IDs
// and counters as JavaScript numbers, so convert only values that are safe.
types.setTypeParser(20, (value: string) => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('PostgreSQL BIGINT value exceeds JavaScript safe integer range.');
  }
  return parsed;
});

export type PostgresPool = Pool;
export type PostgresTransactionClient = PoolClient;

export function createPostgresPool(connectionString = process.env.DATABASE_URL): Pool {
  if (!connectionString?.trim()) {
    throw new Error('DATABASE_URL is required to create the PostgreSQL connection pool.');
  }

  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'nex-api',
  });

  // Avoid printing connection strings or credentials in logs.
  pool.on('error', () => {
    console.error('NEX PostgreSQL pool encountered an idle client error.');
  });

  return pool;
}

export async function verifyPostgresConnection(pool: Pool): Promise<void> {
  await pool.query('SELECT 1');
}

/**
 * Apply the base schema and auth compatibility columns on an explicitly
 * supplied pool. This is not called automatically during server startup.
 */
export async function initializePostgresSchema(pool: Pool): Promise<void> {
  await withPostgresTransaction(pool, async (client) => {
    await client.query(POSTGRES_SCHEMA_SQL);

    // These columns are added to SQLite users by ensureColumn() in db.ts.
    // Keep them in PostgreSQL too: auth responses and security checks read them.
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS emoji_status TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS profile_color TEXT NOT NULL DEFAULT 'bronze',
        ADD COLUMN IF NOT EXISTS profile_music_json TEXT NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS send_sound BIGINT NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS send_by_enter BIGINT NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS last_login_at TEXT,
        ADD COLUMN IF NOT EXISTS suspended_until TEXT,
        ADD COLUMN IF NOT EXISTS suspension_reason TEXT NOT NULL DEFAULT ''
    `);
  });
}

export async function withPostgresTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original operation error.
    }
    throw error;
  } finally {
    client.release();
  }
}
