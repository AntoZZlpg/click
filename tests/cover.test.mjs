import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverTitle, coverHTML } from '../js/cover.js';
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

test('every motif renders svg', () => {
  for (const g of GAMES) assert.match(coverHTML(g, 'lg'), /<svg/);
});

import { textOn } from '../js/cover.js';
test('textOn picks dark ink on light colors and white on dark ones', () => {
  assert.equal(textOn('#F4F31F'), '#2D2D30');
  assert.equal(textOn('#F2E8CF'), '#2D2D30');
  assert.equal(textOn('#1B263B'), '#FFFFFF');
  assert.equal(textOn('#D7263D'), '#FFFFFF');
});
