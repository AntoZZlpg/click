// La copia de seguridad (scripts/backup.sh) sale cifrada y se puede recuperar con la contraseña.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const hasPg = spawnSync('psql', ['-d', 'postgres', '-tAc', 'select 1']).status === 0;
const hasGpg = spawnSync('gpg', ['--version']).status === 0;
const psql = (db, sql) => execFileSync('psql', ['-d', db, '-qtAX', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();

test('backup: public and auth come out encrypted and can be restored with the passphrase', { skip: (!hasPg || !hasGpg) && 'falta Postgres o gpg' }, () => {
  const src = `click_bk_${process.pid}`, dst = `click_rs_${process.pid}`;
  const dir = mkdtempSync(join(tmpdir(), 'click-bk-'));
  const out = join(dir, 'copia.dump.gpg');
  const pass = 'una contraseña larga de prueba';
  psql('postgres', `create database ${src}`);
  psql('postgres', `create database ${dst}`);
  try {
    psql(src, `create schema auth; create table auth.users (id int primary key, email text);
      insert into auth.users values (1, 'secreto@ejemplo.test');
      create table public.lists (user_id int references auth.users, game int); insert into public.lists values (1, 42);
      create schema otro; create table otro.x (a int);`);
    const env = { ...process.env, DB_URL: `postgresql:///${src}`, BACKUP_PASSPHRASE: pass };
    execFileSync('bash', [`${root}scripts/backup.sh`, out], { env, stdio: 'pipe' });

    const bytes = readFileSync(out);
    assert.ok(!bytes.includes('secreto@ejemplo.test') && !bytes.includes('PGDMP'), 'el archivo no se puede leer sin la contraseña');

    const wrong = spawnSync('gpg', ['--batch', '--quiet', '--pinentry-mode', 'loopback', '--passphrase', 'otra', '-d', out]);
    assert.notEqual(wrong.status, 0, 'con otra contraseña no se abre');

    const plain = join(dir, 'copia.dump');
    execFileSync('gpg', ['--batch', '--quiet', '--pinentry-mode', 'loopback', '--passphrase', pass, '-o', plain, '-d', out]);
    psql(dst, 'drop schema public cascade'); // como una base de datos vacía
    execFileSync('pg_restore', ['-d', dst, '--no-owner', plain]);
    assert.equal(psql(dst, 'select email from auth.users'), 'secreto@ejemplo.test');
    assert.equal(psql(dst, 'select game from public.lists'), '42');
    assert.equal(psql(dst, `select count(*) from pg_namespace where nspname = 'otro'`), '0', 'solo public y auth');
  } finally {
    psql('postgres', `drop database if exists ${src}`);
    psql('postgres', `drop database if exists ${dst}`);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('backup: without a passphrase it refuses and leaves no file', { skip: !hasGpg && 'falta gpg' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'click-bk-'));
  const out = join(dir, 'copia.dump.gpg');
  try {
    const r = spawnSync('bash', [`${root}scripts/backup.sh`, out], { env: { ...process.env, DB_URL: 'postgresql:///x', BACKUP_PASSPHRASE: '' } });
    assert.notEqual(r.status, 0);
    assert.match(String(r.stderr), /BACKUP_PASSPHRASE/);
    assert.ok(!existsSync(out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
