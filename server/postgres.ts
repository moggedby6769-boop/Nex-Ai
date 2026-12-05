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
        ADD COLUMN IF NOT EXISTS suspension_reason TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS learning_language TEXT NOT NULL DEFAULT 'en',
        ADD COLUMN IF NOT EXISTS quiz_onboarding_version BIGINT NOT NULL DEFAULT 0
    `);
  });
}


/**
 * Seed/update the public purchase catalogue only for a running application.
 * Schema initialization remains empty so the SQLite-to-PostgreSQL importer can
 * safely verify a pristine target database.
 */
export async function initializePostgresEconomyCatalog(pool: Pool): Promise<void> {
  await withPostgresTransaction(pool, async (client) => {
    await client.query(`
      UPDATE stars_packages SET name='100 Stars',price_uzs=18000,bonus_stars=0,is_popular=0,is_enabled=1
        WHERE id=(SELECT id FROM stars_packages WHERE stars_amount=100 ORDER BY id LIMIT 1);
      INSERT INTO stars_packages (name,stars_amount,price_uzs,bonus_stars,is_popular,is_enabled)
        SELECT '100 Stars',100,18000,0,0,1 WHERE NOT EXISTS (SELECT 1 FROM stars_packages WHERE stars_amount=100);
      UPDATE stars_packages SET is_enabled=0 WHERE stars_amount=100 AND id<>(SELECT id FROM stars_packages WHERE stars_amount=100 ORDER BY id LIMIT 1);

      UPDATE stars_packages SET name='250 Stars',price_uzs=42000,bonus_stars=0,is_popular=0,is_enabled=1
        WHERE id=(SELECT id FROM stars_packages WHERE stars_amount=250 ORDER BY id LIMIT 1);
      INSERT INTO stars_packages (name,stars_amount,price_uzs,bonus_stars,is_popular,is_enabled)
        SELECT '250 Stars',250,42000,0,0,1 WHERE NOT EXISTS (SELECT 1 FROM stars_packages WHERE stars_amount=250);
      UPDATE stars_packages SET is_enabled=0 WHERE stars_amount=250 AND id<>(SELECT id FROM stars_packages WHERE stars_amount=250 ORDER BY id LIMIT 1);

      UPDATE stars_packages SET name='1,000 Stars · Best Offer',price_uzs=155000,bonus_stars=100,is_popular=1,is_enabled=1
        WHERE id=(SELECT id FROM stars_packages WHERE stars_amount=1000 ORDER BY id LIMIT 1);
      INSERT INTO stars_packages (name,stars_amount,price_uzs,bonus_stars,is_popular,is_enabled)
        SELECT '1,000 Stars · Best Offer',1000,155000,100,1,1 WHERE NOT EXISTS (SELECT 1 FROM stars_packages WHERE stars_amount=1000);
      UPDATE stars_packages SET is_enabled=0 WHERE stars_amount=1000 AND id<>(SELECT id FROM stars_packages WHERE stars_amount=1000 ORDER BY id LIMIT 1);
      UPDATE stars_packages SET is_enabled=0 WHERE stars_amount NOT IN (100,250,1000);

      UPDATE premium_plans SET name='NEX Premium · 1 Month',price_uzs=29000,price_stars=300,is_enabled=1
        WHERE id=(SELECT id FROM premium_plans WHERE duration_days=30 ORDER BY id LIMIT 1);
      INSERT INTO premium_plans (name,duration_days,price_uzs,price_stars,is_enabled)
        SELECT 'NEX Premium · 1 Month',30,29000,300,1 WHERE NOT EXISTS (SELECT 1 FROM premium_plans WHERE duration_days=30);
      UPDATE premium_plans SET is_enabled=0 WHERE duration_days=30 AND id<>(SELECT id FROM premium_plans WHERE duration_days=30 ORDER BY id LIMIT 1);

      UPDATE premium_plans SET name='NEX Premium · 3 Months',price_uzs=79000,price_stars=0,
        benefits_json='["Verified Premium profile badge","Exclusive avatar rings & profile themes","50 MB media & document upload limit","48-hour & 72-hour story lifetimes","Exclusive animated stickers & reactions"]',is_enabled=1
        WHERE id=(SELECT id FROM premium_plans WHERE duration_days=90 ORDER BY id LIMIT 1);
      INSERT INTO premium_plans (name,duration_days,price_uzs,price_stars,benefits_json,is_enabled)
        SELECT 'NEX Premium · 3 Months',90,79000,0,'["Verified Premium profile badge","Exclusive avatar rings & profile themes","50 MB media & document upload limit","48-hour & 72-hour story lifetimes","Exclusive animated stickers & reactions"]',1
        WHERE NOT EXISTS (SELECT 1 FROM premium_plans WHERE duration_days=90);
      UPDATE premium_plans SET is_enabled=0 WHERE duration_days=90 AND id<>(SELECT id FROM premium_plans WHERE duration_days=90 ORDER BY id LIMIT 1);

      UPDATE premium_plans SET name='NEX Premium · 6 Months',price_uzs=139000,price_stars=0,
        benefits_json='["Verified Premium profile badge","Exclusive avatar rings & profile themes","50 MB media & document upload limit","48-hour & 72-hour story lifetimes","Exclusive animated stickers & reactions"]',is_enabled=1
        WHERE id=(SELECT id FROM premium_plans WHERE duration_days=180 ORDER BY id LIMIT 1);
      INSERT INTO premium_plans (name,duration_days,price_uzs,price_stars,benefits_json,is_enabled)
        SELECT 'NEX Premium · 6 Months',180,139000,0,'["Verified Premium profile badge","Exclusive avatar rings & profile themes","50 MB media & document upload limit","48-hour & 72-hour story lifetimes","Exclusive animated stickers & reactions"]',1
        WHERE NOT EXISTS (SELECT 1 FROM premium_plans WHERE duration_days=180);
      UPDATE premium_plans SET is_enabled=0 WHERE duration_days=180 AND id<>(SELECT id FROM premium_plans WHERE duration_days=180 ORDER BY id LIMIT 1);

      UPDATE premium_plans SET name='NEX Premium · 1 Year',price_uzs=249000,price_stars=2800,is_enabled=1
        WHERE id=(SELECT id FROM premium_plans WHERE duration_days=365 ORDER BY id LIMIT 1);
      INSERT INTO premium_plans (name,duration_days,price_uzs,price_stars,is_enabled)
        SELECT 'NEX Premium · 1 Year',365,249000,2800,1 WHERE NOT EXISTS (SELECT 1 FROM premium_plans WHERE duration_days=365);
      UPDATE premium_plans SET is_enabled=0 WHERE duration_days=365 AND id<>(SELECT id FROM premium_plans WHERE duration_days=365 ORDER BY id LIMIT 1);
      UPDATE premium_plans SET is_enabled=0 WHERE duration_days NOT IN (30,90,180,365);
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
