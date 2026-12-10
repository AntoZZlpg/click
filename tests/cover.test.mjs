import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverTitle, coverHTML, caseHTML, boxHTML } from '../js/cover.js';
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

test('boxHTML is a case that opens: lid with the front, inside with the game card', () => {
  const one = GAMES.find(g => g.platform === 'Switch');
  const two = GAMES.find(g => g.platform === 'Switch 2');
  const a = boxHTML(one);
  assert.match(a, /class="box"/);
  assert.match(a, /class="box__lid"/);
  assert.ok(a.includes(caseHTML(one, 'md')), 'the lid shows the closed case');
  assert.match(a, /class="gcard gcard--s1"/);
  assert.match(boxHTML(two), /class="gcard gcard--s2"/);
});
