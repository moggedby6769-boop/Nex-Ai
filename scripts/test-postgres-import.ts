import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createPostgresPool, initializePostgresSchema } from '../server/postgres.ts';
import { SQLITE_SOURCE_TABLES } from '../server/postgres-schema.ts';

if (process.env.NEX_POSTGRES_TEST_MODE !== 'true') {
  throw new Error('Refusing to run PostgreSQL import tests unless NEX_POSTGRES_TEST_MODE=true.');
}

const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nex-postgres-import-'));
const databaseUrl = new URL(process.env.DATABASE_URL || '');
if (!['localhost', '127.0.0.1', 'postgres'].includes(databaseUrl.hostname)) {
  throw new Error('Import integration tests may only run against a local PostgreSQL test service.');
}
const adminPool = createPostgresPool(databaseUrl.toString());
const testDatabase = 'nex_import_test_' + process.pid;
databaseUrl.pathname = '/' + testDatabase;
const testDatabaseUrl = databaseUrl.toString();
let pool: ReturnType<typeof createPostgresPool> | undefined;

const tables = [
  {
    name: 'users',
    rows: [
      { id: 701, phone: '+99890000701', username: 'import_user_701', full_name: 'Import User 701', status: 'approved' },
      { id: 702, phone: '+99890000702', username: 'import_user_702', full_name: 'Import User 702', status: 'approved' },
    ],
  },
  {
    name: 'sessions',
    rows: [{ id: 801, user_id: 701, token_hash: 'fixture-session-hash', expires_at: '2099-01-01T00:00:00.000Z' }],
  },
  {
    name: 'device_vaults',
    rows: [{ vault_id: 'fixture-vault-701' }],
  },
  {
    name: 'device_accounts',
    rows: [{ vault_id: 'fixture-vault-701', session_id: 801, user_id: 701, is_active: 1 }],
  },
  {
    name: 'chats',
    rows: [{ id: 901, type: 'private', title: 'Import fixture chat', created_by: 701 }],
  },
  {
    name: 'chat_members',
    rows: [
      { chat_id: 901, user_id: 701, role: 'owner' },
      { chat_id: 901, user_id: 702, role: 'member' },
    ],
  },
  {
    name: 'messages',
    rows: [
      { id: 1001, chat_id: 901, sender_id: 701, content: 'First fixture message' },
      { id: 1002, chat_id: 901, sender_id: 702, content: 'Reply fixture message', reply_to_id: 1001 },
    ],
  },
];

async function main() {
  try {
    await adminPool.query('CREATE DATABASE ' + '"' + testDatabase + '"');
    pool = createPostgresPool(testDatabaseUrl);
    await initializePostgresSchema(pool);
    const rowsByTable = new Map(tables.map(table => [table.name, table.rows]));
    const columnInfo = await pool.query(
      'SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=current_schema() ORDER BY table_name,ordinal_position'
    );
    const columnsByTable = new Map<string, string[]>();
    for (const column of columnInfo.rows) {
      const columns = columnsByTable.get(column.table_name) || [];
      columns.push(column.column_name);
      columnsByTable.set(column.table_name, columns);
    }
    const manifestTables = SQLITE_SOURCE_TABLES.map(name => {
      const rows = rowsByTable.get(name) || [];
      const columns = columnsByTable.get(name) || [];
      const file = name + '.json';
      const serializedRows = JSON.stringify(rows);
      fs.writeFileSync(path.join(exportDir, file), serializedRows);
      return {
        name, rows: rows.length, file,
        sha256: createHash('sha256').update(serializedRows).digest('hex'),
        createSql: 'CREATE TABLE "' + name + '" ()',
        columns: columns.map(column => ({ name: column })),
        foreignKeys: [],
        indexes: [],
      };
    });
    const manifest = {
      format: 'nex-sqlite-json-v3',
      exportedAt: new Date().toISOString(),
      sourceDatabase: 'fixture.db',
      tables: manifestTables,
      schemaObjects: manifestTables.map(table => ({ type: 'table', name: table.name, tbl_name: table.name, sql: table.createSql })),
    };
    fs.writeFileSync(path.join(exportDir, 'manifest.json'), JSON.stringify(manifest));

    const verifiedExport = spawnSync('bun', ['run', 'scripts/verify-sqlite-export.ts', exportDir], {
      encoding: 'utf8',
      env: { ...process.env },
    });
    assert.equal(verifiedExport.status, 0, 'Standalone export verifier should accept a valid fixture: ' + verifiedExport.stderr);

    const dryRun = spawnSync('bun', ['run', 'scripts/import-postgres.ts', exportDir], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: testDatabaseUrl } });
    assert.equal(dryRun.status, 0, 'Importer dry-run should succeed: ' + dryRun.stderr);
    const before = await pool.query('SELECT COUNT(*)::int AS count FROM users');
    assert.equal(before.rows[0].count, 0, 'Dry-run must not write any rows');

    const usersFile = path.join(exportDir, 'users.json');
    const originalUsersFile = fs.readFileSync(usersFile, 'utf8');
    fs.writeFileSync(usersFile, originalUsersFile.replace('Import User 701', 'Tampered User 701'));
    const checksumRefused = spawnSync('bun', ['run', 'scripts/import-postgres.ts', exportDir], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });
    assert.notEqual(checksumRefused.status, 0, 'Importer must reject a modified export file');
    assert.match(checksumRefused.stderr + checksumRefused.stdout, /SHA-256 checksum mismatch/i);
    const verifierRefused = spawnSync('bun', ['run', 'scripts/verify-sqlite-export.ts', exportDir], {
      encoding: 'utf8',
      env: { ...process.env },
    });
    assert.notEqual(verifierRefused.status, 0, 'Standalone verifier must reject a modified export file');
    assert.match(verifierRefused.stderr + verifierRefused.stdout, /SHA-256 checksum mismatch/i);
    fs.writeFileSync(usersFile, originalUsersFile);

    const manifestPath = path.join(exportDir, 'manifest.json');
    const originalManifest = fs.readFileSync(manifestPath, 'utf8');
    const manifestData = JSON.parse(originalManifest);

    const unsafeManifest = structuredClone(manifestData);
    unsafeManifest.tables[0].file = '../users.json';
    fs.writeFileSync(manifestPath, JSON.stringify(unsafeManifest));
    const unsafeFilenameRefused = spawnSync('bun', ['run', 'scripts/import-postgres.ts', exportDir], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });
    assert.notEqual(unsafeFilenameRefused.status, 0, 'Importer must reject path traversal filenames');
    assert.match(unsafeFilenameRefused.stderr + unsafeFilenameRefused.stdout, /unsafe export filename/i);

    const duplicateManifest = structuredClone(manifestData);
    duplicateManifest.tables[1].name = duplicateManifest.tables[0].name;
    duplicateManifest.tables[1].file = 'users-copy.json';
    fs.writeFileSync(manifestPath, JSON.stringify(duplicateManifest));
    const duplicateTableRefused = spawnSync('bun', ['run', 'scripts/import-postgres.ts', exportDir], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });
    assert.notEqual(duplicateTableRefused.status, 0, 'Importer must reject duplicate table declarations');
    assert.match(duplicateTableRefused.stderr + duplicateTableRefused.stdout, /duplicate table names/i);

    const missingManifest = structuredClone(manifestData);
    missingManifest.tables = missingManifest.tables.slice(1);
    fs.writeFileSync(manifestPath, JSON.stringify(missingManifest));
    const missingTableRefused = spawnSync('bun', ['run', 'scripts/import-postgres.ts', exportDir], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });
    assert.notEqual(missingTableRefused.status, 0, 'Importer must reject missing source tables');
    assert.match(missingTableRefused.stderr + missingTableRefused.stdout, /source table set does not match/i);

    fs.writeFileSync(manifestPath, originalManifest);
    const execute = spawnSync('bun', ['run', 'scripts/import-postgres.ts', exportDir, '--execute'], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: testDatabaseUrl } });
    assert.equal(execute.status, 0, 'Importer execute should succeed: ' + execute.stderr + execute.stdout);

    const checks = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users) AS users,
        (SELECT COUNT(*)::int FROM sessions) AS sessions,
        (SELECT COUNT(*)::int FROM device_accounts) AS device_accounts,
        (SELECT COUNT(*)::int FROM chat_members) AS chat_members,
        (SELECT COUNT(*)::int FROM messages) AS messages,
        (SELECT content FROM messages WHERE id = 1002) AS reply_content,
        (SELECT reply_to_id FROM messages WHERE id = 1002) AS reply_to_id
    `);
    assert.deepEqual(checks.rows[0], {
      users: 2,
      sessions: 1,
      device_accounts: 1,
      chat_members: 2,
      messages: 2,
      reply_content: 'Reply fixture message',
      reply_to_id: 1001,
    });

    const nextUser = await pool.query(
      "INSERT INTO users (phone, username, full_name) VALUES ('+99890000703', 'import_sequence_check', 'Sequence Check') RETURNING id"
    );
    assert.equal(Number(nextUser.rows[0].id), 703, 'Identity sequence must advance past imported explicit IDs');

    const refused = spawnSync('bun', ['run', 'scripts/import-postgres.ts', exportDir, '--execute'], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: testDatabaseUrl } });
    assert.notEqual(refused.status, 0, 'Importer must refuse a non-empty target database');
    assert.match(refused.stderr + refused.stdout, /target PostgreSQL tables are not empty/i);

    console.log('PostgreSQL import integration test passed: export verification, checksum tamper rejection, unsafe-path/duplicate/missing-table refusal, dry-run, FK-linked data, IDs, self-reply, identity sequence, and non-empty-target refusal.');
  } finally {
    if (pool) await pool.end();
    try {
      await adminPool.query('DROP DATABASE IF EXISTS ' + '"' + testDatabase + '"' + ' WITH (FORCE)');
    } finally {
      await adminPool.end();
      fs.rmSync(exportDir, { recursive: true, force: true });
    }
  }
}

main().catch(error => {
  console.error('PostgreSQL import integration test failed:', error);
  process.exitCode = 1;
});
