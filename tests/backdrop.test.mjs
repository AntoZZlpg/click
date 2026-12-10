import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skyLayout, ICON_KINDS, SKY_ICONS } from '../js/backdrop.js';

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('skyLayout spreads n icons across the width with varied kinds', () => {
  const items = skyLayout(12, seq(0.05, 0.5, 0.95, 0.3, 0.7));
  assert.equal(items.length, 12);
  for (const it of items) {
    assert.ok(it.x >= 0 && it.x <= 100, `x ${it.x}`);
    assert.ok(it.size >= 22 && it.size <= 56, `size ${it.size}`);
    assert.ok(it.duration >= 26 && it.duration <= 60, `duration ${it.duration}`);
    assert.ok(it.delay <= 0, 'starts mid-flight');
    assert.ok(ICON_KINDS.includes(it.kind));
  }
  assert.ok(new Set(items.map(i => i.kind)).size >= 6, 'mixes icon kinds');
});

test('icons are spread in lanes so they do not bunch up', () => {
  const xs = skyLayout(10, () => 0.5).map(i => i.x).sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 8, `lanes ${xs}`);
});

test('every icon kind has an svg drawing', () => {
  for (const k of ICON_KINDS) assert.match(SKY_ICONS[k], /^<svg viewBox="0 0 24 24"/);
});
