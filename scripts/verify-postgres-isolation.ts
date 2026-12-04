import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const entry = path.join(root, 'server-postgres.ts');
const visited = new Set<string>();
const queue = [entry];
const violations: string[] = [];

function resolveLocalImport(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    base + '.ts',
    base + '.tsx',
    base + '.js',
    base + '.mjs',
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  if (/\.js$/i.test(base)) candidates.push(base.replace(/\.js$/i, '.ts'));
  return candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null;
}

while (queue.length) {
  const file = queue.shift()!;
  if (visited.has(file)) continue;
  visited.add(file);

  const relative = path.relative(root, file).replace(/\\/g, '/');
  if (/(^|\\/)db\\.ts$/i.test(relative)
    || /(^|\\/)server\\/routes\\/(auth|social|messaging|stories|economy|admin|quiz)\\.ts$/i.test(relative)
    || /(^|\\/)server\\/(realtime|security)\\.ts$/i.test(relative)) {
    violations.push('PostgreSQL runtime reaches SQLite module: ' + relative);
  }

  const source = fs.readFileSync(file, 'utf8');
  // Type-only imports are erased by TypeScript and do not create runtime dependencies.
  const importPattern = /\\b(?:import|export)\\s+(type\\s+)?(?:[^'"]*?\\s+from\\s+)?['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(importPattern)) {
    if (match[1]) continue;
    const specifier = match[2];
    if (specifier === 'better-sqlite3') {
      violations.push(relative + ' imports better-sqlite3 directly');
      continue;
    }
    const resolved = resolveLocalImport(file, specifier);
    if (resolved) queue.push(resolved);
  }
}

assert.deepEqual(violations, [], 'PostgreSQL runtime must remain isolated from SQLite modules');
console.log('PostgreSQL import isolation passed: ' + visited.size + ' local modules checked.');
