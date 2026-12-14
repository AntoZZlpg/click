// Supabase rechaza UPDATE y DELETE sin WHERE cuando la consulta llega por la API (pg-safeupdate),
// y el Postgres de las pruebas no lo hace: aquí se mira la última versión de cada función.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../supabase/migrations/', import.meta.url);

test('sql: every UPDATE and DELETE inside a function has a WHERE (Supabase refuses them otherwise)', () => {
  const latest = new Map();
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(new URL(f, dir), 'utf8');
    for (const m of sql.matchAll(/create\s+or\s+replace\s+function\s+([\w.]+)\s*\([\s\S]*?\$(\w*)\$([\s\S]*?)\$\2\$/gi)) {
      latest.set(m[1].toLowerCase(), { file: f, body: m[3] });
    }
  }
  const bad = [];
  for (const [name, { file, body }] of latest) {
    const code = body.replace(/--[^\n]*/g, '');
    for (const s of code.matchAll(/(?<!do\s)\b(update\s+[\w.]+\s+(?:as\s+\w+\s+|\w+\s+)?set|delete\s+from)\b[^;]*(?:;|$)/gi)) {
      if (!/\bwhere\b/i.test(s[0])) bad.push(`${file} ${name}: ${s[0].replace(/\s+/g, ' ').slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, []);
});
