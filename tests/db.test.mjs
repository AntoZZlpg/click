// Prueba la base de datos (supabase/migrations) en un Postgres local, si lo hay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const hasPg = spawnSync('psql', ['-d', 'postgres', '-tAc', 'select 1']).status === 0;

test('database: catalogue is public, each user only sees and changes their own data, search tolerates accents and typos', { skip: !hasPg && 'no hay Postgres local' }, () => {
  const db = `click_test_${process.pid}`;
  execFileSync('psql', ['-d', 'postgres', '-qc', `create database ${db}`]);
  try {
    const run = file => execFileSync('psql', ['-d', db, '-q', '-v', 'ON_ERROR_STOP=1', '-f', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    run(`${root}tests/db/stub.sql`);
    for (const m of readdirSync(`${root}supabase/migrations`).sort()) run(`${root}supabase/migrations/${m}`);
    assert.match(run(`${root}tests/db/checks.sql`), /todo bien/);
  } catch (e) {
    assert.fail(String(e.stderr || e.message));
  } finally {
    execFileSync('psql', ['-d', 'postgres', '-qc', `drop database if exists ${db}`]);
  }
});
