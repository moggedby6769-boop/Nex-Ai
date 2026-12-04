import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createPostgresPool, withPostgresTransaction } from '../server/postgres.ts';
import { POSTGRES_SCHEMA_TABLES, SQLITE_SOURCE_TABLES } from '../server/postgres-schema.ts';

type Manifest = {
  format: string;
  tables: Array<{ name: string; rows: number; file: string; sha256: string; columns: Array<{ name: string }> }>;
};

const exportDir = path.resolve(process.env.NEX_SQLITE_EXPORT_DIR || process.argv[2] || 'nex-sqlite-export');
const execute = process.argv.includes('--execute');
const manifestPath = path.join(exportDir, 'manifest.json');

if (!fs.existsSync(manifestPath)) {
  throw new Error('SQLite export manifest not found. Run bun run db:export-sqlite first.');
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Manifest;
if (manifest.format !== 'nex-sqlite-json-v3' || !Array.isArray(manifest.tables)) {
  throw new Error('Unsupported SQLite export format.');
}

const sourceNames = manifest.tables.map(table => table.name);
const sourceFiles = manifest.tables.map(table => table.file);
if (new Set(sourceFiles).size !== sourceFiles.length) {
  throw new Error('Import refused: multiple tables reference the same export file.');
}
if (new Set(sourceNames).size !== sourceNames.length) {
  throw new Error('Import refused: SQLite export manifest contains duplicate table names.');
}
const missingSourceTables = SQLITE_SOURCE_TABLES.filter(name => !sourceNames.includes(name));
const unexpectedSourceTables = sourceNames.filter(name => !(SQLITE_SOURCE_TABLES as readonly string[]).includes(name));
if (missingSourceTables.length || unexpectedSourceTables.length) {
  throw new Error(
    'Import refused: SQLite source table set does not match the reviewed schema. Missing: ' +
    (missingSourceTables.join(', ') || 'none') + '; unexpected: ' +
    (unexpectedSourceTables.join(', ') || 'none')
  );
}
const sourceTables = new Map(manifest.tables.map(table => [table.name, table]));
const targetTables: string[] = [...SQLITE_SOURCE_TABLES];
const unmappedTables = targetTables.filter(name => !(POSTGRES_SCHEMA_TABLES as readonly string[]).includes(name));
if (unmappedTables.length) {
  throw new Error('Import refused: PostgreSQL schema is missing source tables: ' + unmappedTables.join(', '));
}
for (const table of manifest.tables) {
  if (!Array.isArray(table.columns) || !table.columns.length || table.columns.some(column => !column || typeof column.name !== 'string' || !column.name)) {
    throw new Error('Import refused: missing source column metadata for table: ' + table.name);
  }
  if (new Set(table.columns.map(column => column.name)).size !== table.columns.length) {
    throw new Error('Import refused: duplicate source column metadata for table: ' + table.name);
  }
  if (!Number.isSafeInteger(table.rows) || table.rows < 0) {
    throw new Error('Import refused: invalid row count for table: ' + table.name);
  }
  if (table.file !== table.name + '.json' || path.basename(table.file) !== table.file || !table.file.endsWith('.json')) {
    throw new Error('Import refused: unsafe export filename for table: ' + table.name);
  }
  if (typeof table.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(table.sha256)) {
    throw new Error('Import refused: missing or invalid SHA-256 checksum for table: ' + table.name);
  }
  const filePath = path.resolve(exportDir, table.file);
  if (!filePath.startsWith(exportDir + path.sep) || !fs.existsSync(filePath)) {
    throw new Error('Import refused: missing or invalid export file for table: ' + table.name);
  }
  const fileStat = fs.lstatSync(filePath);
  if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
    throw new Error('Import refused: export file must be a regular non-symlink file: ' + table.name);
  }
  const fileContent = fs.readFileSync(filePath, 'utf8');
  if (createHash('sha256').update(fileContent).digest('hex') !== table.sha256) {
    throw new Error('Import refused: SHA-256 checksum mismatch for table: ' + table.name);
  }
  const rows = JSON.parse(fileContent);
  if (!Array.isArray(rows) || rows.length !== table.rows) {
    throw new Error('Import refused: export row count does not match manifest for table: ' + table.name);
  }
  if (rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error('Import refused: export contains a non-object row in table: ' + table.name);
  }
  const declaredColumns = new Set(table.columns.map(column => column.name));
  const unexpectedRowColumns = [...new Set((rows as Array<Record<string, unknown>>).flatMap(row => Object.keys(row)))]
    .filter(column => !declaredColumns.has(column));
  if (unexpectedRowColumns.length) {
    throw new Error('Import refused: row contains undeclared columns in ' + table.name + ': ' + unexpectedRowColumns.join(', '));
  }
}
const pool = createPostgresPool();

function quoteIdentifier(value: string) {
  return '"' + value.replaceAll('"', '""') + '"';
}

async function main() {
  const tableInfo = await pool.query(
    "SELECT table_name,column_name,is_identity,is_generated,ordinal_position FROM information_schema.columns WHERE table_schema=current_schema() ORDER BY table_name,ordinal_position"
  );
  const columnsByTable = new Map<string, Array<{ name: string; identity: string; generated: string }>>();
  for (const row of tableInfo.rows) {
    const list = columnsByTable.get(row.table_name) || [];
    list.push({ name: row.column_name, identity: row.is_identity, generated: row.is_generated });
    columnsByTable.set(row.table_name, list);
  }

  const missingTables = POSTGRES_SCHEMA_TABLES.filter(name => !columnsByTable.has(name));
  if (missingTables.length) {
    throw new Error('PostgreSQL schema is incomplete. Missing tables: ' + missingTables.join(', '));
  }

  for (const table of manifest.tables) {
    const sourceColumns = table.columns.map(column => column.name).sort();
    const targetColumns = (columnsByTable.get(table.name) || [])
      .filter(column => column.generated !== 'ALWAYS')
      .map(column => column.name)
      .sort();
    if (sourceColumns.length !== targetColumns.length || sourceColumns.some((column, index) => column !== targetColumns[index])) {
      throw new Error('Import refused: source/target column mismatch for table: ' + table.name);
    }
  }

  const dependencies = await pool.query(
    "SELECT DISTINCT child.relname AS table_name,parent.relname AS referenced_table FROM pg_constraint con JOIN pg_class child ON child.oid=con.conrelid JOIN pg_class parent ON parent.oid=con.confrelid JOIN pg_namespace ns ON ns.oid=child.relnamespace WHERE con.contype='f' AND ns.nspname=current_schema()"
  );
  const targetSet = new Set<string>(targetTables);
  const incoming = new Map<string, number>(targetTables.map(name => [name, 0]));
  const outgoing = new Map<string, string[]>(targetTables.map(name => [name, []]));
  for (const edge of dependencies.rows) {
    const child = String(edge.table_name), parent = String(edge.referenced_table);
    if (!targetSet.has(child) || !targetSet.has(parent) || child === parent) continue;
    if (!outgoing.get(parent)!.includes(child)) {
      outgoing.get(parent)!.push(child);
      incoming.set(child, (incoming.get(child) || 0) + 1);
    }
  }

  const ready = targetTables.filter(name => incoming.get(name) === 0).sort();
  const order: string[] = [];
  while (ready.length) {
    const table = ready.shift()!;
    order.push(table);
    for (const child of outgoing.get(table) || []) {
      const next = (incoming.get(child) || 0) - 1;
      incoming.set(child, next);
      if (next === 0) ready.push(child);
    }
    ready.sort();
  }
  if (order.length !== targetTables.length) {
    const cyclic = targetTables.filter(name => !order.includes(name));
    throw new Error('Foreign-key dependency cycle prevents a safe import: ' + cyclic.join(', '));
  }

  const counts = new Map<string, number>();
  for (const table of POSTGRES_SCHEMA_TABLES) {
    const count = await pool.query('SELECT COUNT(*)::bigint AS count FROM ' + quoteIdentifier(table));
    counts.set(table, Number(count.rows[0].count));
  }
  const occupied = [...counts].filter(([, count]) => count > 0);
  if (occupied.length) {
    throw new Error('Import refused: target PostgreSQL tables are not empty: ' + occupied.map(([name,count]) => name + '=' + count).join(', '));
  }

  const plan = order.map(name => {
    const entry = sourceTables.get(name)!;
    return { table: name, rows: Number(entry.rows), file: entry.file };
  });
  console.log((execute ? 'EXECUTE' : 'DRY RUN') + ': ' + plan.length + ' PostgreSQL tables in foreign-key order.');
  for (const item of plan) console.log(item.table + ': ' + item.rows + ' rows');
  if (!execute) {
    console.log('No data was written. Re-run with --execute to import into an empty PostgreSQL database.');
    return;
  }

  await withPostgresTransaction(pool, async client => {
    await client.query('LOCK TABLE ' + POSTGRES_SCHEMA_TABLES.map(quoteIdentifier).join(',') + ' IN ACCESS EXCLUSIVE MODE');
    for (const table of POSTGRES_SCHEMA_TABLES) {
      const count = await client.query('SELECT COUNT(*)::bigint AS count FROM ' + quoteIdentifier(table));
      if (Number(count.rows[0].count) > 0) {
        throw new Error('Import refused: target PostgreSQL table is no longer empty: ' + table);
      }
    }
    const results: Array<{ table: string; rows: number }> = [];
    for (const table of order) {
      const entry = sourceTables.get(table)!;
      const filePath = path.resolve(exportDir, entry.file);
      if (!filePath.startsWith(exportDir + path.sep) || !fs.existsSync(filePath)) {
        throw new Error('Invalid or missing export file for table: ' + table);
      }
      const fileStat = fs.lstatSync(filePath);
      if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
        throw new Error('Export file must be a regular non-symlink file: ' + table);
      }
      const fileContent = fs.readFileSync(filePath, 'utf8');
      if (createHash('sha256').update(fileContent).digest('hex') !== entry.sha256) {
        throw new Error('SHA-256 checksum mismatch for table: ' + table);
      }
      const rows = JSON.parse(fileContent);
      if (!Array.isArray(rows) || rows.length !== Number(entry.rows)) {
        throw new Error('Export row count does not match manifest for table: ' + table);
      }
      if (!rows.length) {
        results.push({ table, rows: 0 });
        continue;
      }
      const available = columnsByTable.get(table)!;
      const allowed = new Set(available.filter(column => column.generated !== 'ALWAYS').map(column => column.name));
      const columns = [...new Set((rows as Array<Record<string, unknown>>).flatMap(row => Object.keys(row)))].filter(column => allowed.has(column));
      if (!columns.length) throw new Error('No compatible columns found for table: ' + table);
      const quotedColumns = columns.map(quoteIdentifier).join(',');
      const insertPrefix = 'INSERT INTO ' + quoteIdentifier(table) + ' (' + quotedColumns + ') VALUES ';
      const chunkSize = Math.max(1, Math.min(250, Math.floor(60000 / columns.length)));
      for (let offset = 0; offset < rows.length; offset += chunkSize) {
        const chunk = rows.slice(offset, offset + chunkSize);
        const values: unknown[] = [];
        const valueRows = chunk.map((row: Record<string, unknown>) => '(' + columns.map(column => {
          values.push(Object.prototype.hasOwnProperty.call(row, column) ? row[column] : null);
          return '$' + values.length;
        }).join(',') + ')').join(',');
        await client.query(insertPrefix + valueRows, values);
      }
      results.push({ table, rows: rows.length });
      console.log('Imported ' + table + ': ' + rows.length + ' rows');
    }

    for (const table of order) {
      const identityColumns = columnsByTable.get(table)!.filter(column => column.identity === 'YES');
      for (const column of identityColumns) {
        const sequence = await client.query('SELECT pg_get_serial_sequence($1,$2) AS name',[table,column.name]);
        if (!sequence.rows[0]?.name) continue;
        const max = await client.query('SELECT MAX(' + quoteIdentifier(column.name) + ') AS value FROM ' + quoteIdentifier(table));
        const value = max.rows[0].value === null ? 1 : Number(max.rows[0].value);
        await client.query('SELECT setval($1::regclass,$2,$3)',[sequence.rows[0].name,value,max.rows[0].value !== null]);
      }
    }
    for (const item of results) {
      const check = await client.query('SELECT COUNT(*)::bigint AS count FROM ' + quoteIdentifier(item.table));
      if (Number(check.rows[0].count) !== item.rows) {
        throw new Error('Post-import row-count mismatch for table: ' + item.table);
      }
    }
    return results;
  });

  console.log('PostgreSQL import completed and all imported row counts verified.');
}

main()
  .catch(error => {
    console.error('PostgreSQL import stopped:', error instanceof Error ? error.message : 'Unknown error.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
