import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SLOTS, PIECES, DEFAULT_AVATAR, normalizeAvatar, avatarSvg, bannerSvg, piece, isFree } from '../js/avatar.js';

test('avatar: unknown pieces, pieces of another slot and unknown slots fall back to the defaults', () => {
  assert.deepEqual(normalizeAvatar({ hair: 'h-nope', eyes: 'm-sonrisa', zzz: 1 }), DEFAULT_AVATAR);
  assert.deepEqual(normalizeAvatar(null), DEFAULT_AVATAR);
  assert.deepEqual(normalizeAvatar('x'), DEFAULT_AVATAR);
  assert.equal(normalizeAvatar({ hair: 'h-afro' }).hair, 'h-afro');
  assert.equal(avatarSvg({ hair: 'h-nope' }), avatarSvg(DEFAULT_AVATAR));
  assert.match(avatarSvg({}), /^<svg [^>]*viewBox="0 0 100 100"/);
});

test('avatar: every slot has free choices, skin is always free, four free banners, fair prices', () => {
  assert.deepEqual(new Set(SLOTS), new Set(['bg', 'face', 'skin', 'hair', 'hairColor', 'eyes', 'mouth', 'extra']));
  for (const slot of SLOTS) {
    assert.ok(PIECES.filter(p => p.slot === slot && p.price === 0).length >= 5, `${slot} tiene al menos 5 gratis`);
    assert.ok(isFree(DEFAULT_AVATAR[slot]) && piece(DEFAULT_AVATAR[slot]).slot === slot, `por defecto en ${slot} es gratis`);
  }
  assert.ok(PIECES.filter(p => p.slot === 'skin').every(p => p.price === 0));
  assert.equal(PIECES.filter(p => p.kind === 'banner' && p.price === 0).length, 4);
  assert.ok(PIECES.filter(p => p.kind === 'banner' && p.price > 0).length >= 6);
  for (const p of PIECES) assert.ok(p.price === 0 || (p.price >= 20 && p.price <= 300), `${p.id} cuesta entre 20 y 300`);
  assert.equal(new Set(PIECES.map(p => p.id)).size, PIECES.length, 'ids sin repetir');
  assert.ok(PIECES.every(p => p.name), 'cada pieza tiene nombre');
});

test('avatar: every piece changes the drawing, every banner is different', () => {
  const base = avatarSvg(DEFAULT_AVATAR);
  for (const p of PIECES.filter(q => q.kind === 'avatar')) {
    if (p.id === DEFAULT_AVATAR[p.slot]) continue;
    assert.notEqual(avatarSvg({ ...DEFAULT_AVATAR, [p.slot]: p.id }), base, `${p.id} se ve`);
  }
  const banners = PIECES.filter(p => p.kind === 'banner').map(p => bannerSvg(p.id));
  assert.ok(banners.every(b => b.startsWith('<svg')));
  assert.equal(new Set(banners).size, banners.length);
  assert.equal(bannerSvg('b-nope'), bannerSvg('b-cielo'));
});

test('avatar: the shop in the database lists exactly these pieces and prices', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0007_perfil_monedas_tienda.sql', import.meta.url), 'utf8');
  const seed = [...sql.matchAll(/\('([a-z]-[a-z0-9-]+)',\s*'(avatar|banner)',\s*(?:'(\w+)'|null),\s*'([^']+)',\s*(\d+)/g)]
    .map(m => [m[1], m[2], m[3] ?? null, m[4], Number(m[5])]);
  const mine = PIECES.map(p => [p.id, p.kind, p.slot, p.name, p.price]);
  const key = a => a.join('|');
  assert.deepEqual(seed.map(key).sort(), mine.map(key).sort());
});

test('avatar: the title is escaped', () => {
  const svg = avatarSvg(DEFAULT_AVATAR, { title: '<b>"x"&' });
  assert.ok(svg.includes('<title>&lt;b&gt;&quot;x&quot;&amp;</title>'));
  assert.ok(!svg.includes('<b>'));
  assert.match(avatarSvg(DEFAULT_AVATAR, { size: 40 }), /width="40" height="40"/);
});
