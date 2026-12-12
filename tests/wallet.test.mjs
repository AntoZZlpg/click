import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';
import { createWallet } from '../js/wallet.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

// Reloj a mano: los avisos se guardan y se lanzan cuando la prueba quiere
function manualTimers() {
  const due = [], delays = [];
  return {
    delays,
    setTimer: (fn, ms) => { due.push(fn); delays.push(ms); return due.length; },
    clearTimer: id => { due[id - 1] = null; },
    pending: () => due.filter(Boolean).length,
    async run() { const fns = due.splice(0).filter(Boolean); for (const f of fns) f(); await new Promise(r => setTimeout(r, 0)); },
  };
}

// Servidor falso con la forma de profileApi(): earn / claim / mine
function fakeApi({ coins = 0, claimed = false, grant = n => n, left = 300 } = {}) {
  const api = {
    coins, calls: [], fail: false,
    async mine() { api.calls.push(['mine']); return { coins: api.coins }; },
    async claim(n) {
      api.calls.push(['claim', n]);
      const c = claimed ? 0 : Math.min(n, 100);
      claimed = true;
      api.coins += c;
      return { coins: api.coins, claimed: c };
    },
    async earn(n) {
      api.calls.push(['earn', n]);
      if (api.fail) throw new Error('sin red');
      const g = grant(n);
      api.coins += g;
      return { coins: api.coins, granted: g, left: typeof left === 'function' ? left() : left };
    },
  };
  return api;
}

const setup = (init = {}, apiOpts) => {
  const store = createStore(memStorage(init));
  const t = manualTimers();
  const wallet = createWallet({ store, every: 4000, setTimer: t.setTimer, clearTimer: t.clearTimer });
  return { store, t, wallet, api: fakeApi(apiOpts) };
};

test('wallet: a guest keeps coins on this device', () => {
  const { store, wallet } = setup({ 'click.coins': 4 });
  const seen = [];
  wallet.onChange(n => seen.push(n));
  assert.equal(wallet.tap(), 5);
  assert.equal(store.get('coins'), 5);
  assert.equal(wallet.value(), 5);
  assert.deepEqual(seen, [5]);
});

test('wallet: signing in brings the guest coins to the account', async () => {
  const { store, wallet, api } = setup({ 'click.coins': 30 }, { coins: 5 });
  await wallet.signIn(api);
  assert.deepEqual(api.calls, [['claim', 30]]);
  assert.equal(wallet.value(), 35);
  assert.equal(store.get('coins'), 0);
});

test('wallet: only 100 guest coins move; the rest stay on the device', async () => {
  const { store, wallet, api } = setup({ 'click.coins': 150 }, { coins: 5 });
  await wallet.signIn(api);
  assert.equal(wallet.value(), 105);
  assert.equal(store.get('coins'), 50);
});

test('wallet: an account that already brought its coins keeps the guest ones on the device', async () => {
  const { store, wallet, api } = setup({ 'click.coins': 30 }, { coins: 5, claimed: true });
  await wallet.signIn(api);
  assert.equal(wallet.value(), 5);
  assert.equal(store.get('coins'), 30);
});

test('wallet: with no guest coins it just reads the account', async () => {
  const { wallet, api } = setup({}, { coins: 9 });
  await wallet.signIn(api);
  assert.deepEqual(api.calls, [['mine']]);
  assert.equal(wallet.value(), 9);
});

test('wallet: signed-in taps are sent in a batch, not written to the device', async () => {
  const { store, t, wallet, api } = setup({}, { coins: 10 });
  await wallet.signIn(api);
  assert.equal(wallet.tap(), 11);
  assert.equal(wallet.tap(), 12);
  assert.equal(store.get('coins', 0), 0);
  assert.equal(t.pending(), 1, 'un solo envío programado');
  await t.run();
  assert.deepEqual(api.calls.at(-1), ['earn', 2]);
  assert.equal(wallet.value(), 12);
  assert.equal(t.pending(), 0);
});

test('wallet: taps the server did not count yet stay and are sent again', async () => {
  const { t, wallet, api } = setup({}, { coins: 10, grant: n => Math.min(n, 2) });
  await wallet.signIn(api);
  wallet.tap(); wallet.tap(); wallet.tap();
  await t.run();
  assert.equal(wallet.value(), 13, 'la cifra no baja');
  assert.equal(t.pending(), 1, 'se vuelve a enviar');
  await t.run();
  assert.deepEqual(api.calls.at(-1), ['earn', 1]);
  assert.equal(wallet.value(), 13);
});

test('wallet: when the daily limit is reached the shown count goes back to the server one', async () => {
  const { t, wallet, api } = setup({}, { coins: 10, grant: () => 1, left: 0 });
  await wallet.signIn(api);
  wallet.tap(); wallet.tap(); wallet.tap();
  await t.run();
  assert.equal(wallet.value(), 11);
  assert.equal(t.pending(), 0);
});

test('wallet: a failed send keeps the taps and tries again', async () => {
  const { t, wallet, api } = setup({}, { coins: 10 });
  await wallet.signIn(api);
  api.fail = true;
  wallet.tap(); wallet.tap();
  await t.run();
  assert.equal(wallet.value(), 12);
  assert.equal(t.pending(), 1);
  api.fail = false;
  await t.run();
  assert.deepEqual(api.calls.at(-1), ['earn', 2]);
  assert.equal(wallet.value(), 12);
});

test('wallet: after a purchase the server count is shown', async () => {
  const { wallet, api } = setup({}, { coins: 100 });
  await wallet.signIn(api);
  wallet.set(60);
  assert.equal(wallet.value(), 60);
});

test('wallet: signing out shows the device coins again and drops pending taps', async () => {
  const { store, t, wallet, api } = setup({ 'click.coins': 150 }, { coins: 5 });
  await wallet.signIn(api);
  wallet.tap();
  wallet.signOut();
  assert.equal(wallet.value(), 50);
  assert.equal(t.pending(), 0);
  assert.equal(wallet.tap(), 51);
  assert.equal(store.get('coins'), 51);
});

test('wallet: signing out while the account is still loading stays signed out', async () => {
  const { store, wallet, api } = setup({ 'click.coins': 3 }, { coins: 5 });
  let release;
  const slow = { ...api, claim: n => new Promise(r => { release = () => r({ coins: 5 + n, claimed: n }); }) };
  const going = wallet.signIn(slow);
  wallet.signOut();
  release();
  await going;
  // Las 3 ya pasaron a la cuenta: no se quedan también en el aparato
  assert.equal(wallet.value(), 0);
  assert.equal(wallet.tap(), 1);
  assert.equal(store.get('coins'), 1);
});

test('wallet: while the server keeps failing it waits longer each time, then goes back to normal', async () => {
  const { t, wallet, api } = setup();
  await wallet.signIn(api);
  api.fail = true;
  wallet.tap();
  for (let i = 0; i < 6; i++) await t.run();
  assert.deepEqual(t.delays, [4000, 8000, 16000, 32000, 60000, 60000, 60000], 'el doble cada vez, como mucho un minuto');
  api.fail = false;
  await t.run();
  assert.equal(api.coins, 1, 'al volver la red se cuenta el toque');
  wallet.tap();
  assert.equal(t.delays.at(-1), 4000, 'y se vuelve al ritmo normal');
});
