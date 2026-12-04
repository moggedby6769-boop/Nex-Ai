import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const sourcePath = path.resolve(process.env.NEX_SQLITE_PATH || 'data/nex.db');
const outputDir = path.resolve(process.argv[2] || 'nex-sqlite-export');

if (!fs.existsSync(sourcePath)) {
  console.error(`SQLite database not found: ${sourcePath}`);
  process.exit(1);
}
if (outputDir === sourcePath || outputDir.startsWith(sourcePath + path.sep)) {
  console.error('Export directory must not be inside the SQLite database file path.');
  process.exit(1);
}

fs.mkdirSync(outputDir, { recursive: true });
const db = new Database(sourcePath, { readonly: true, fileMustExist: true });
db.pragma('query_only = ON');

try {
  // Start one read transaction before integrity checks so validation and export
  // observe the exact same SQLite snapshot, even if another process is writing.
  db.exec('BEGIN');
  const integrity = db.pragma('integrity_check') as Array<{ integrity_check: string }>;
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
    throw new Error('SQLite integrity_check failed; export stopped.');
  }

  const foreignKeyIssues = db.pragma('foreign_key_check') as Array<Record<string, unknown>>;
  if (foreignKeyIssues.length > 0) {
    console.error('SQLite foreign_key_check found violations:');
    console.error(JSON.stringify(foreignKeyIssues.slice(0, 20), null, 2));
    throw new Error(`Foreign-key integrity check failed (${foreignKeyIssues.length} issue(s)); export stopped.`);
  }

  // Keep rows and schema metadata on the validated read snapshot.
  const schemaObjects = db.prepare(`
    SELECT type, name, tbl_name, sql
    FROM sqlite_master
    WHERE name NOT LIKE 'sqlite_%'
      AND type IN ('table', 'index', 'view', 'trigger')
    ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, name
  `).all() as Array<{ type: string; name: string; tbl_name: string; sql: string | null }>;

  const tables = schemaObjects
    .filter((item) => item.type === 'table')
    .map((item) => item.name);

  const manifest: {
    format: string;
    exportedAt: string;
    sourceDatabase: string;
    tables: Array<{
      name: string;
      rows: number;
      file: string;
      sha256: string;
      createSql: string | null;
      columns: unknown[];
      foreignKeys: unknown[];
      indexes: unknown[];
    }>;
    schemaObjects: typeof schemaObjects;
  } = {
    format: 'nex-sqlite-json-v3',
    exportedAt: new Date().toISOString(),
    sourceDatabase: path.basename(sourcePath),
    tables: [],
    schemaObjects,
  };

  for (const table of tables) {
    // Identifiers originate from sqlite_master and are quoted before interpolation.
    const quoted = '"' + table.replaceAll('"', '""') + '"';
    const rows = db.prepare(`SELECT * FROM ${quoted}`).all();
    const file = `${table}.json`;
    const serializedRows = JSON.stringify(rows);
    fs.writeFileSync(path.join(outputDir, file), serializedRows, { mode: 0o600 });
    const sha256 = createHash('sha256').update(serializedRows).digest('hex');

    const columns = db.pragma(`table_info("${table.replaceAll('"', '""')}")`) as unknown as unknown[];
    const foreignKeys = db.pragma(`foreign_key_list("${table.replaceAll('"', '""')}")`) as unknown as unknown[];
    const indexes = db.pragma(`index_list("${table.replaceAll('"', '""')}")`) as unknown as unknown[];

    manifest.tables.push({
      name: table,
      rows: rows.length,
      file,
      sha256,
      createSql: schemaObjects.find((item) => item.type === 'table' && item.name === table)?.sql ?? null,
      columns,
      foreignKeys,
      indexes,
    });
    console.log(`Exported ${table}: ${rows.length} rows`);
  }

  db.exec('COMMIT');
  fs.writeFileSync(
    path.join(outputDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    { mode: 0o600 },
  );
  console.log(`Export complete: ${manifest.tables.length} tables -> ${outputDir}`);
  console.log('WARNING: export contains private account data and password/session hashes. Keep it private.');
} catch (error) {
  try { db.exec('ROLLBACK'); } catch {}
  throw error;
} finally {
  db.close();
}
