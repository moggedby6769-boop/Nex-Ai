import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

type ExportTable = {
  name: string;
  rows: number;
  file: string;
  sha256: string;
  createSql: string | null;
  columns: unknown[];
  foreignKeys: Array<{ table?: string; from?: string; to?: string }>;
  indexes: unknown[];
};

type ExportManifest = {
  format: string;
  exportedAt: string;
  tables: ExportTable[];
  schemaObjects: Array<{ type: string; name: string; tbl_name: string; sql: string | null }>;
};

const inputDir = path.resolve(process.argv[2] || 'nex-sqlite-export');
const manifestPath = path.join(inputDir, 'manifest.json');

function fail(message: string): never {
  console.error(`Export verification failed: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(manifestPath)) {
  fail(`manifest.json not found in ${inputDir}`);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ExportManifest;
if (manifest.format !== 'nex-sqlite-json-v3') fail('unsupported manifest format');
if (!Array.isArray(manifest.tables) || !Array.isArray(manifest.schemaObjects)) {
  fail('manifest is missing tables or schemaObjects arrays');
}

const names = new Set<string>();
const tableNames = new Set(manifest.tables.map((table) => table.name));
let totalRows = 0;
let totalColumns = 0;
let totalForeignKeys = 0;
let totalIndexes = 0;

for (const table of manifest.tables) {
  if (!table.name || names.has(table.name)) fail(`empty or duplicate table name: ${table.name}`);
  names.add(table.name);

  if (table.file !== table.name + '.json' || path.basename(table.file) !== table.file || !table.file.endsWith('.json')) {
    fail(`unsafe data filename for table ${table.name}`);
  }
  if (!Number.isSafeInteger(table.rows) || table.rows < 0) fail(`invalid row count for ${table.name}`);
  if (!table.createSql || !Array.isArray(table.columns) || !Array.isArray(table.foreignKeys) || !Array.isArray(table.indexes)) {
    fail(`incomplete schema metadata for ${table.name}`);
  }

  if (typeof table.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(table.sha256)) fail(`invalid SHA-256 checksum for ${table.name}`);
  const dataPath = path.join(inputDir, table.file);
  if (!fs.existsSync(dataPath)) fail(`missing data file: ${table.file}`);
  const fileStat = fs.lstatSync(dataPath);
  if (!fileStat.isFile() || fileStat.isSymbolicLink()) fail(`data file must be a regular non-symlink file: ${table.file}`);
  const fileContent = fs.readFileSync(dataPath, 'utf8');
  if (createHash('sha256').update(fileContent).digest('hex') !== table.sha256) fail(`SHA-256 checksum mismatch for ${table.name}`);
  const rows: unknown = JSON.parse(fileContent);
  if (!Array.isArray(rows)) fail(`data file is not a JSON array: ${table.file}`);
  if (rows.length !== table.rows) {
    fail(`row count mismatch for ${table.name}: manifest=${table.rows}, file=${rows.length}`);
  }

  for (const fk of table.foreignKeys) {
    if (fk.table && !tableNames.has(fk.table)) {
      fail(`foreign key in ${table.name} points to missing table ${fk.table}`);
    }
  }

  totalRows += rows.length;
  totalColumns += table.columns.length;
  totalForeignKeys += table.foreignKeys.length;
  totalIndexes += table.indexes.length;
}

const declaredTables = manifest.schemaObjects.filter((item) => item.type === 'table').length;
if (declaredTables !== manifest.tables.length) {
  fail(`table schema count mismatch: objects=${declaredTables}, exports=${manifest.tables.length}`);
}

console.log('SQLite export verified (structure, SHA-256 checksums and row counts).');
console.log(`Tables: ${manifest.tables.length}`);
console.log(`Rows: ${totalRows}`);
console.log(`Columns: ${totalColumns}`);
console.log(`Foreign keys: ${totalForeignKeys}`);
console.log(`Indexes: ${totalIndexes}`);
console.log('No row contents or credentials were printed.');
