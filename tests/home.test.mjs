import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowGames, pushRecent } from '../js/home.js';

const g = id => ({ id, title: `Juego ${id}` });
const featured = Array.from({ length: 14 }, (_, i) => g(`f${i}`));

test('row shows 12 games: the featured ones when nothing was opened', () => {
  const row = rowGames([], featured);
  assert.equal(row.length, 12);
  assert.deepEqual(row.slice(0, 2).map(x => x.id), ['f0', 'f1']);
});

test('recently opened games come first, without duplicates', () => {
  const row = rowGames([g('celeste'), g('hades'), g('celeste'), g('f0')], featured);
  assert.deepEqual(row.slice(0, 3).map(x => x.id), ['celeste', 'hades', 'f0']);
  assert.equal(new Set(row.map(x => x.id)).size, 12);
});

test('pushRecent moves a game to the front and keeps at most 12', () => {
  assert.deepEqual(pushRecent(['a', 'b', 'c'], 'b'), ['b', 'a', 'c']);
  const many = Array.from({ length: 12 }, (_, i) => `g${i}`);
  const out = pushRecent(many, 'new');
  assert.equal(out.length, 12);
  assert.equal(out[0], 'new');
  assert.ok(!out.includes('g11'));
});
