import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverTitle, coverHTML, caseHTML, cardHTML } from '../js/cover.js';
import { GAMES } from '../js/data.js';

test('coverTitle splits a franchise prefix from the subtitle', () => {
  assert.deepEqual(coverTitle('The Legend of Zelda: Tears of the Kingdom'), { kicker: 'The Legend of Zelda', main: 'Tears of the Kingdom' });
  assert.deepEqual(coverTitle('Hades'), { kicker: '', main: 'Hades' });
});

test('coverHTML escapes text and carries game colors', () => {
  const html = coverHTML({ ...GAMES[0], title: '<b>x</b>: y' }, 'sm');
  assert.ok(!html.includes('<b>x</b>'));
  assert.ok(html.includes(GAMES[0].color));
  assert.ok(html.includes('aria-hidden="true"'));
});

test('every game renders a real photo or a designed cover', () => {
  for (const g of GAMES) assert.match(coverHTML(g, 'lg'), /<img|<svg/);
});

test('games with a real cover use the photo, others fall back to the designed cover', () => {
  const botw = GAMES.find(g => g.id === 'botw');
  const a = coverHTML(botw, 'sm');
  assert.match(a, /<img[^>]+src="assets\/covers\/botw\.webp"/);
  assert.match(a, /loading="lazy"/);
  assert.match(a, /cover--photo/);
  const b = coverHTML({ ...botw, id: 'sin-portada' }, 'sm');
  assert.ok(!b.includes('<img'));
  assert.match(b, /<svg/);
});

import { COVERS } from '../js/covers.js';
import { existsSync } from 'node:fs';
test('all 70 games have a real cover file', () => {
  const missing = GAMES.filter(g => !COVERS[g.id] || !existsSync(new URL('../' + COVERS[g.id].file, import.meta.url)));
  assert.deepEqual(missing.map(g => g.id), []);
});

import { textOn } from '../js/cover.js';
test('textOn picks dark ink on light colors and white on dark ones', () => {
  assert.equal(textOn('#F4F31F'), '#2D2D30');
  assert.equal(textOn('#F2E8CF'), '#2D2D30');
  assert.equal(textOn('#1B263B'), '#FFFFFF');
  assert.equal(textOn('#D7263D'), '#FFFFFF');
});

test('caseHTML wraps the cover in a game case with a console band', () => {
  const one = GAMES.find(g => g.platform === 'Switch');
  const two = GAMES.find(g => g.platform === 'Switch 2');
  const a = caseHTML(one, 'sm');
  assert.match(a, /class="gcase gcase--sm"/);
  assert.match(a, /aria-hidden="true"/);
  assert.match(a, /class="gcase__band"/);
  assert.ok(a.includes(coverHTML(one, 'sm')), 'contains the cover');
  assert.match(a, /<span class="gcase__plat">Switch<\/span>/);
  assert.match(caseHTML(two, 'md'), /<span class="gcase__plat">Switch 2<\/span>/);
});

test('cardHTML is the game card: grey for Switch, red for Switch 2, with the cover on its label', () => {
  const one = GAMES.find(g => g.platform === 'Switch');
  const two = GAMES.find(g => g.platform === 'Switch 2');
  const a = cardHTML(one);
  assert.match(a, /class="gcard gcard--s1"/);
  assert.match(cardHTML(two), /class="gcard gcard--s2"/);
  assert.match(a, /class="gcard__label"/);
  assert.ok(a.includes(coverHTML(one, 'xs')), 'the label shows the cover');
});

test('a game from the catalog shows its IGDB cover, sharp on retina screens', () => {
  const g = { id: '999999', title: 'Zelda', platform: 'Switch 2', platforms: ['Switch 2'], cover: 'co5vmg', color: '#3A5A8C', accent: '#F2C14E', motif: 'triangle' };
  const html = coverHTML(g, 'sm');
  assert.match(html, /cover--photo/);
  assert.match(html, /src="https:\/\/images\.igdb\.com\/igdb\/image\/upload\/t_cover_big\/co5vmg\.webp"/);
  assert.match(html, /srcset="[^"]*t_cover_big_2x\/co5vmg\.webp 2x"/);
  assert.match(html, /cover__badge/, 'Switch 2 only: red badge');
  // Sin carátula: la portada diseñada, como siempre
  assert.doesNotMatch(coverHTML({ ...g, cover: null }, 'sm'), /<img/);
});

test('the IGDB cover wins; the stored cover is used offline, found by the new game number', () => {
  const base = { title: 'Zelda', platform: 'Switch', platforms: ['Switch'], color: '#3A5A8C', accent: '#F2C14E', motif: 'triangle' };
  assert.match(coverHTML({ ...base, id: '7346', cover: 'co3p2d' }, 'sm'), /images\.igdb\.com/);
  assert.match(coverHTML({ ...base, id: '7346', cover: null }, 'sm'), /assets\/covers\/botw\.webp/);
});
