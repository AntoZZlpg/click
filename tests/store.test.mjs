import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}

test('toggle adds then removes an id', () => {
  const s = createStore(memStorage());
  assert.equal(s.toggle('fav', 'odyssey'), true);
  assert.equal(s.has('fav', 'odyssey'), true);
  assert.equal(s.toggle('fav', 'odyssey'), false);
  assert.equal(s.has('fav', 'odyssey'), false);
});

test('lists persist across stores on the same storage', () => {
  const st = memStorage();
  createStore(st).toggle('own', 'hades');
  createStore(st).toggle('done', 'celeste');
  const s2 = createStore(st);
  assert.deepEqual(s2.list('own'), ['hades']);
  assert.deepEqual(s2.list('done'), ['celeste']);
});

test('corrupt JSON yields empty lists without throwing', () => {
  const s = createStore(memStorage({ 'click.fav': '{not json', 'click.compare': '42' }));
  assert.deepEqual(s.list('fav'), []);
  assert.deepEqual(s.compare(), []);
});

test('storage that throws never breaks the app', () => {
  const bad = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('x'); } };
  const s = createStore(bad);
  assert.equal(s.toggle('fav', 'a'), true);
  assert.equal(s.has('fav', 'a'), true);
  assert.equal(s.get('muted', false), false);
});

test('missing storage works in memory', () => {
  const s = createStore(null);
  s.set('muted', true);
  assert.equal(s.get('muted', false), true);
});

test('compare keeps at most two, newest win, no duplicates', () => {
  const s = createStore(memStorage());
  s.addCompare('a');
  s.addCompare('a');
  assert.deepEqual(s.compare(), ['a']);
  s.addCompare('b');
  assert.deepEqual(s.addCompare('c'), ['b', 'c']);
  s.removeCompare('b');
  assert.deepEqual(s.compare(), ['c']);
  s.clearCompare();
  assert.deepEqual(s.compare(), []);
});

test('get/set round-trip with default', () => {
  const s = createStore(memStorage());
  assert.equal(s.get('booted', false), false);
  s.set('booted', true);
  assert.equal(s.get('booted', false), true);
});

test('renameIds moves old game ids to new ones in every list, once', () => {
  const mem = new Map([
    ['click.fav', JSON.stringify(['botw', 'x', '7346'])],
    ['click.own', JSON.stringify(['odyssey'])],
    ['click.recent', JSON.stringify(['botw', 'odyssey'])],
    ['click.compare', JSON.stringify(['odyssey', 'botw'])],
  ]);
  const storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const store = createStore(storage);
  const map = { botw: '7346', odyssey: '26758' };
  assert.equal(store.renameIds(map), true);
  assert.deepEqual(store.list('fav'), ['7346', 'x']);
  assert.deepEqual(store.list('own'), ['26758']);
  assert.deepEqual(store.list('done'), []);
  assert.deepEqual(store.get('recent'), ['7346', '26758']);
  assert.deepEqual(store.compare(), ['26758', '7346']);
  // Lo recuerda: la segunda vez no toca nada
  assert.equal(createStore(storage).renameIds(map), false);
});
