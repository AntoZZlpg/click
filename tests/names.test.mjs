import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanName, normName, nameProblem, BANNED } from '../js/names.js';

test('names: spaces are tidied before saving', () => {
  assert.equal(cleanName('  Ana   la  Rápida '), 'Ana la Rápida');
  assert.equal(cleanName(null), '');
});

test('names: normalising undoes accents, number tricks, separators and repeated letters', () => {
  assert.equal(normName('Péééla_d0'), 'pelado');
  assert.equal(normName('Ñ-@5'), 'nas');
  assert.equal(normName('SHIIIT'), 'shit');
});

test('names: format and words are checked like the server does', () => {
  assert.equal(nameProblem('ab'), 'nombre');
  assert.equal(nameProblem('Ana!'), 'nombre');
  assert.equal(nameProblem('P.u.t.a'), 'nombre');
  assert.equal(nameProblem('x'.repeat(21)), 'nombre');
  assert.equal(nameProblem('Ñandú 99'), null);
  assert.equal(nameProblem('  Ana   Pro '), null);
  assert.equal(nameProblem('Put4 000'), 'palabra');
  assert.equal(nameProblem('SHIIIT'), 'palabra');
  assert.equal(nameProblem('Calcetín'), null);
  assert.equal(nameProblem('Maricarmen'), null);
  assert.equal(nameProblem('Torpedo'), null);
});

test('names: the word list is the same one the database uses', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0007_perfil_monedas_tienda.sql', import.meta.url), 'utf8');
  const block = sql.slice(sql.indexOf('insert into public.banned_words'), sql.indexOf(';', sql.indexOf('insert into public.banned_words')));
  const words = [...block.matchAll(/'([a-z]+)'/g)].map(m => m[1]);
  assert.ok(words.length > 40);
  assert.deepEqual([...BANNED].sort(), words.sort());
  for (const w of BANNED) assert.equal(normName(w), w, `${w} ya está normalizada`);
});
