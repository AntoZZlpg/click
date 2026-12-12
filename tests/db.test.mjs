// Prueba la base de datos (supabase/migrations) en un Postgres local, si lo hay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const hasPg = spawnSync('psql', ['-d', 'postgres', '-tAc', 'select 1']).status === 0;

test('database: catalogue is public, each user only sees and changes their own data, search tolerates accents and typos', { skip: !hasPg && 'no hay Postgres local' }, () => {
  const db = `click_test_${process.pid}`;
  execFileSync('psql', ['-d', 'postgres', '-qc', `create database ${db}`]);
  try {
    const run = (file, vars = []) => execFileSync('psql', ['-d', db, '-q', '-v', 'ON_ERROR_STOP=1', ...vars, '-f', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    run(`${root}tests/db/stub.sql`);
    for (const m of readdirSync(`${root}supabase/migrations`).sort()) run(`${root}supabase/migrations/${m}`);
    // Los mismos casos de filtros del chat que prueba tests/chat.test.mjs en el navegador
    const cases = readFileSync(`${root}tests/chat-cases.json`, 'utf8');
    assert.match(run(`${root}tests/db/checks.sql`, ['-v', `chat_cases=${cases}`]), /todo bien/);
  } catch (e) {
    assert.fail(String(e.stderr || e.message));
  } finally {
    execFileSync('psql', ['-d', 'postgres', '-qc', `drop database if exists ${db}`]);
  }
});

// Dos personas se piden amistad a la vez: tienen que acabar siendo amigas, no con dos solicitudes cruzadas
test('database: two people asking each other for friendship at the same time end up friends', { skip: !hasPg && 'no hay Postgres local' }, async () => {
  const db = `click_race_${process.pid}`;
  execFileSync('psql', ['-d', 'postgres', '-qc', `create database ${db}`]);
  const sql = q => execFileSync('psql', ['-d', db, '-qtAX', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
  const session = q => new Promise((resolve, reject) => {
    const p = spawn('psql', ['-d', db, '-qtAX', '-v', 'ON_ERROR_STOP=1', '-c', q]);
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('close', code => (code === 0 ? resolve(out) : reject(new Error(err))));
  });
  try {
    execFileSync('psql', ['-d', db, '-q', '-v', 'ON_ERROR_STOP=1', '-f', `${root}tests/db/stub.sql`]);
    for (const m of readdirSync(`${root}supabase/migrations`).sort()) execFileSync('psql', ['-d', db, '-q', '-v', 'ON_ERROR_STOP=1', '-f', `${root}supabase/migrations/${m}`]);
    const A = '00000000-0000-0000-0000-0000000000a1', B = '00000000-0000-0000-0000-0000000000b1';
    sql(`insert into auth.users (id, email) values ('${A}', 'a@ejemplo.test'), ('${B}', 'b@ejemplo.test');
         update public.profiles set display_name = 'Ana', friend_code = 'CK-11111111' where id = '${A}';
         update public.profiles set display_name = 'Bea', friend_code = 'CK-22222222' where id = '${B}';`);
    const ask = (who, code, wait) => `begin; set local role authenticated; set local request.jwt.claim.sub = '${who}';
      select send_friend_request('${code}')->>'status'; select pg_sleep(${wait}); commit;`;
    // Ana pide y tarda en terminar; mientras, Bea pide a Ana
    const first = session(ask(A, 'CK-22222222', 1.5));
    await new Promise(r => setTimeout(r, 400));
    const second = session(ask(B, 'CK-11111111', 0));
    const [a, b] = await Promise.all([first, second]);
    assert.equal(a.trim(), 'sent');
    assert.equal(b.trim(), 'friends');
    assert.equal(sql('select count(*) from public.friendships'), '1');
    assert.equal(sql('select count(*) from public.friend_requests'), '0');
  } finally {
    execFileSync('psql', ['-d', 'postgres', '-qc', `drop database if exists ${db}`]);
  }
});
