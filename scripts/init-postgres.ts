import { createPostgresPool, initializePostgresSchema, verifyPostgresConnection } from '../server/postgres.ts';

const pool = createPostgresPool();
try {
  await verifyPostgresConnection(pool);
  await initializePostgresSchema(pool);
  console.log('PostgreSQL schema initialized safely.');
} catch (error) {
  console.error('PostgreSQL schema initialization failed:', error instanceof Error ? error.message : 'Unknown error.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
