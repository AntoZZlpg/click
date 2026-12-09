import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowGames, pushRecent } from '../js/home.js';
import { GAMES } from '../js/data.js';

test('row shows 12 games, best rated first when nothing was opened', () => {
  const row = rowGames([]);
  assert.equal(row.length, 12);
  const best = Math.max(...GAMES.map(g => g.score));
  assert.equal(row[0].score, best);
  for (let i = 1; i < row.length; i++) assert.ok(row[i - 1].score >= row[i].score);
});

test('recently opened games come first, without duplicates, unknown ids ignored', () => {
  const row = rowGames(['celeste', 'nope', 'hades', 'celeste']);
  assert.deepEqual(row.slice(0, 2).map(g => g.id), ['celeste', 'hades']);
  assert.equal(new Set(row.map(g => g.id)).size, 12);
});

test('pushRecent moves a game to the front and keeps at most 12', () => {
  assert.deepEqual(pushRecent(['a', 'b', 'c'], 'b'), ['b', 'a', 'c']);
  const many = Array.from({ length: 12 }, (_, i) => `g${i}`);
  const out = pushRecent(many, 'new');
  assert.equal(out.length, 12);
  assert.equal(out[0], 'new');
  assert.ok(!out.includes('g11'));
});
