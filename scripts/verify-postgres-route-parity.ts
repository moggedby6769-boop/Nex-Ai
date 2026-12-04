import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const domains = [
  { name: 'auth', sqlite: ['auth.ts'], postgres: ['postgres-auth.ts'] },
  { name: 'social', sqlite: ['social.ts'], postgres: ['postgres-social.ts'] },
  { name: 'messaging', sqlite: ['messaging.ts'], postgres: ['postgres-messaging.ts'] },
  { name: 'stories', sqlite: ['stories.ts'], postgres: ['postgres-stories.ts'] },
  { name: 'economy', sqlite: ['economy.ts'], postgres: ['postgres-economy.ts'] },
  { name: 'administration', sqlite: ['admin.ts'], postgres: ['postgres-admin.ts', 'postgres-admin-economy.ts'] },
  { name: 'quiz', sqlite: ['quiz.ts'], postgres: ['postgres-quiz.ts'] },
];

function readRouteSurface(files: string[], isSqlite: boolean) {
  const routes: string[] = [];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, 'server/routes', file), 'utf8');
    const routerNames = isSqlite
      ? [...source.matchAll(/export const\s+(\w+)\s*=\s*Router\(\)/g)].map(match => match[1])
      : [];
    const routePattern = /(\w+)\.(get|post|put|patch|delete)\(\s*(['"`])([^'"`]+)\3/g;
    for (const match of source.matchAll(routePattern)) {
      if (isSqlite && !routerNames.includes(match[1])) continue;
      const method = match[2].toUpperCase();
      const routePath = match[4].replace(/:\\w+/g, ':param');
      routes.push(method + ' ' + routePath);
    }
  }
  return routes;
}

let total = 0;
for (const domain of domains) {
  const sqlite = readRouteSurface(domain.sqlite, true);
  const postgres = readRouteSurface(domain.postgres, false);
  const sqliteSet = new Set(sqlite);
  const postgresSet = new Set(postgres);
  const missing = [...sqliteSet].filter(route => !postgresSet.has(route));
  const extra = [...postgresSet].filter(route => !sqliteSet.has(route));
  const duplicates = postgres.filter((route, index) => postgres.indexOf(route) !== index);
  assert.deepEqual(missing, [], domain.name + ': missing PostgreSQL routes');
  assert.deepEqual(extra, [], domain.name + ': unexpected PostgreSQL routes');
  assert.deepEqual(duplicates, [], domain.name + ': duplicate PostgreSQL routes');
  assert.equal(sqlite.length, sqliteSet.size, domain.name + ': duplicate SQLite route declarations');
  total += sqlite.length;
  console.log(domain.name + ': ' + sqlite.length + ' routes matched');
}
assert.equal(total, 158, 'Reviewed API route count changed; update this check after a deliberate audit.');
console.log('PostgreSQL route parity passed: all ' + total + ' method/path declarations match.');
