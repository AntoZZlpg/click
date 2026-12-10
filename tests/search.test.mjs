import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../js/data.js';
import { normalize, filterGames, allGenres } from '../js/search.js';

const FIELDS = ['id','title','platform','year','genres','players','hours','score','color','accent','motif','blurb','dev'];
const MOTIFS = ['circle','stripes','grid','star','wave','triangle','dots'];

test('catalog has at least 55 games with all fields', () => {
  assert.ok(GAMES.length >= 55, `only ${GAMES.length}`);
  for (const g of GAMES) {
    for (const f of FIELDS) assert.ok(g[f] !== undefined && g[f] !== '', `${g.id} missing ${f}`);
    assert.ok(['Switch','Switch 2'].includes(g.platform), g.id);
    assert.ok(MOTIFS.includes(g.motif), `${g.id} motif`);
    assert.ok(Array.isArray(g.genres) && g.genres.length > 0, g.id);
  }
});

test('ids are unique', () => {
  assert.equal(new Set(GAMES.map(g => g.id)).size, GAMES.length);
});

test('normalize strips accents and case', () => {
  assert.equal(normalize('Pokémon ÉPICO'), 'pokemon epico');
});

test('search "pokemon" finds accented titles', () => {
  const r = filterGames(GAMES, { q: 'pokemon' });
  assert.ok(r.length > 0);
  for (const g of r) assert.ok(normalize(g.title + ' ' + g.dev + ' ' + g.genres.join(' ')).includes('pokemon'));
});

test('platform filter', () => {
  const r = filterGames(GAMES, { platform: 'Switch 2' });
  assert.ok(r.length > 0);
  assert.ok(r.every(g => g.platform === 'Switch 2'));
});

test('genre filter', () => {
  const genre = allGenres(GAMES)[0];
  const r = filterGames(GAMES, { genre });
  assert.ok(r.length > 0 && r.every(g => g.genres.includes(genre)));
});

test('players filter keeps games with at least N players', () => {
  const r = filterGames(GAMES, { players: 4 });
  assert.ok(r.length > 0 && r.every(g => g.players >= 4));
});

test('sort by title uses Spanish collation', () => {
  const r = filterGames(GAMES, { sort: 'title' });
  const titles = r.map(g => g.title);
  assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b, 'es')));
});

test('sort by score descending, hours ascending', () => {
  const s = filterGames(GAMES, { sort: 'score' }).map(g => g.score);
  assert.deepEqual(s, [...s].sort((a, b) => b - a));
  const h = filterGames(GAMES, { sort: 'hours' }).map(g => g.hours);
  assert.deepEqual(h, [...h].sort((a, b) => a - b));
});

test('impossible filter returns empty array', () => {
  assert.deepEqual(filterGames(GAMES, { q: 'zzzzqqq' }), []);
});

test('allGenres is sorted and unique', () => {
  const gs = allGenres(GAMES);
  assert.equal(new Set(gs).size, gs.length);
  assert.deepEqual(gs, [...gs].sort((a, b) => a.localeCompare(b, 'es')));
});

test('catalog games with missing data (no studio, score or players) still filter and sort', () => {
  const games = [
    { id: '1', title: 'Sin datos', dev: null, genres: [], players: null, hours: null, score: null, platform: 'Switch', year: null },
    { id: '2', title: 'Con datos', dev: 'Estudio', genres: ['Rol'], players: 4, hours: 10, score: 80, platform: 'Switch', year: 2020 },
  ];
  assert.deepEqual(filterGames(games, { q: 'null' }), []);
  assert.deepEqual(filterGames(games, { sort: 'score' }).map(x => x.id), ['2', '1']);
  assert.deepEqual(filterGames(games, { sort: 'hours' }).map(x => x.id), ['2', '1']);
  assert.deepEqual(filterGames(games, { sort: 'year' }).map(x => x.id), ['2', '1']);
  assert.deepEqual(filterGames(games, { players: 2 }).map(x => x.id), ['2']);
});
