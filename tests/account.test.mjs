import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';
import { createSync } from '../js/account.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

// Servidor falso con la misma forma que supabaseApi()
function fakeApi({ rows = [], coins = 0 } = {}) {
  const api = {
    rows: rows.map(r => ({ fav: false, own: false, done: false, ...r })),
    coins,
    saved: [],
    async loadLists() { return api.rows.map(r => ({ ...r })); },
    async saveFlags(list) {
      api.saved.push(...list);
      for (const r of list) {
        const cur = api.rows.find(x => x.game_id === r.game_id);
        if (cur) Object.assign(cur, r); else api.rows.push({ fav: false, own: false, done: false, ...r });
      }
    },
    async loadCoins() { return api.coins; },
    async saveCoins(n) { api.coins = n; },
  };
  return api;
}

test('store tells who listens when a value changes', () => {
  const store = createStore(memStorage());
  const seen = [];
  const off = store.onChange((key, val) => seen.push([key, val]));
  store.toggle('fav', '7346');
  store.set('coins', 3);
  off();
  store.set('coins', 4);
  assert.deepEqual(seen, [['fav', ['7346']], ['coins', 3]]);
});

test('first sign-in joins what this device had with what the account had', async () => {
  const store = createStore(memStorage({ 'click.fav': ['7346', 'zzz'], 'click.done': ['26758'], 'click.coins': 5 }));
  const api = fakeApi({ rows: [{ game_id: 119388, fav: true }, { game_id: 26758, own: true }], coins: 9 });
  const sync = createSync({ store, api });
  await sync.start();
  assert.deepEqual(store.list('fav').sort(), ['119388', '7346', 'zzz']);
  assert.deepEqual(store.list('own'), ['26758']);
  assert.deepEqual(store.list('done'), ['26758']);
  assert.equal(store.get('coins'), 9);
  // Lo que solo estaba en este aparato sube a la cuenta (los nombres que no son del catálogo no)
  const fav = api.rows.filter(r => r.fav).map(r => r.game_id).sort();
  assert.deepEqual(fav, [119388, 7346]);
  assert.equal(api.rows.find(r => r.game_id === 26758).done, true);
  assert.equal(api.rows.find(r => r.game_id === 26758).own, true);
  sync.stop();
});

test('after signing in, each change is saved to the account', async () => {
  const store = createStore(memStorage());
  const api = fakeApi();
  const sync = createSync({ store, api, wait: 0 });
  await sync.start();
  store.toggle('own', '1942');
  store.toggle('fav', '1942');
  store.toggle('fav', '1942');
  store.set('coins', 12);
  await sync.flush();
  assert.deepEqual(api.rows, [{ game_id: 1942, fav: false, own: true, done: false }]);
  assert.equal(api.coins, 12);
  // Después de cerrar sesión ya no se guarda nada
  sync.stop();
  store.toggle('done', '1942');
  await sync.flush();
  assert.equal(api.rows[0].done, false);
});

test('coins never go down when joining (the higher count wins)', async () => {
  const store = createStore(memStorage({ 'click.coins': 20 }));
  const api = fakeApi({ coins: 3 });
  await createSync({ store, api }).start();
  assert.equal(store.get('coins'), 20);
  assert.equal(api.coins, 20);
});
