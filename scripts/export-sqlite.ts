import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const sourcePath = path.resolve(process.env.NEX_SQLITE_PATH || 'data/nex.db');
const outputDir = path.resolve(process.argv[2] || 'nex-sqlite-export');

if (!fs.existsSync(sourcePath)) {
  console.error(`SQLite database not found: ${sourcePath}`);
  process.exit(1);
}
if (sourcePath === outputDir || outputDir.startsWith(sourcePath + path.sep)) {
  console.error('Export directory must not be inside the SQLite database file path.');
  process.exit(1);
}

fs.mkdirSync(outputDir, { recursive: true });
const db = new Database(sourcePath, { readonly: true, fileMustExist: true });
db.pragma('query_only = ON');

try {
  const integrity = db.pragma('integrity_check') as Array<{ integrity_check: string }>;
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
    throw new Error('SQLite integrity_check failed; export stopped.');
  }

  // A read transaction keeps every table in this export on one consistent snapshot.
  db.exec('BEGIN');
  const tables = (db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all() as Array<{ name: string }>).map((row) => row.name);

  const manifest: {
    format: string;
    exportedAt: string;
    sourceDatabase: string;
    tables: Array<{ name: string; rows: number; file: string }>;
  } = {
    format: 'nex-sqlite-json-v1',
    exportedAt: new Date().toISOString(),
    sourceDatabase: path.basename(sourcePath),
    tables: [],
  };

  for (const table of tables) {
    // Table names come only from sqlite_master and are safely quoted as identifiers.
    const quoted = '"' + table.replaceAll('"', '""') + '"';
    const rows = db.prepare(`SELECT * FROM ${quoted}`).all();
    const file = `${table}.json`;
    fs.writeFileSync(path.join(outputDir, file), JSON.stringify(rows), { mode: 0o600 });
    manifest.tables.push({ name: table, rows: rows.length, file });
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
