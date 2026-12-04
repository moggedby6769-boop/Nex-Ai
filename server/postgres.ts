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
 * Apply the idempotent schema on an explicitly supplied pool.
 * This is not called automatically during server startup.
 */
export async function initializePostgresSchema(pool: Pool): Promise<void> {
  await withPostgresTransaction(pool, async (client) => {
    await client.query(POSTGRES_SCHEMA_SQL);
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
