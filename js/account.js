// Cuenta: une las listas de este aparato con las de la cuenta y guarda cada cambio.
// La lógica no sabe nada de Supabase: habla con un «api» pequeño (supabaseApi abajo).
const LISTS = ['fav', 'own', 'done'];
const isGame = id => /^\d+$/.test(id); // solo los juegos del catálogo pueden guardarse en la cuenta

export function createSync({ store, api, wait = 400 }) {
  let off = null;
  let timer = 0;
  let rows = new Map(); // game_id -> cambios pendientes
  let coins = null;
  const prev = {};

  function queue(id, list, on) {
    if (!isGame(id)) return;
    const n = Number(id);
    rows.set(n, { ...rows.get(n), game_id: n, [list]: on });
  }

  async function flush() {
    clearTimeout(timer);
    const batch = [...rows.values()];
    const c = coins;
    rows = new Map(); coins = null;
    try {
      if (batch.length) await api.saveFlags(batch);
      if (c != null) await api.saveCoins(c);
    } catch (err) {
      console.warn('No se pudo guardar en la cuenta; se reintentará con el próximo cambio', err);
      for (const r of batch) rows.set(r.game_id, { ...r, ...rows.get(r.game_id) });
      if (coins == null) coins = c;
    }
  }

  function onChange(key, val) {
    if (key === 'coins') coins = val;
    else if (LISTS.includes(key)) {
      const now = new Set(Array.isArray(val) ? val : []);
      for (const id of now) if (!prev[key].has(id)) queue(id, key, true);
      for (const id of prev[key]) if (!now.has(id)) queue(id, key, false);
      prev[key] = now;
    } else return;
    clearTimeout(timer);
    timer = setTimeout(flush, wait);
  }

  return {
    async start() {
      const [server, serverCoins] = await Promise.all([api.loadLists(), api.loadCoins()]);
      for (const list of LISTS) {
        const local = store.list(list);
        const there = server.filter(r => r[list]).map(r => String(r.game_id));
        const have = new Set(there);
        for (const id of local) if (!have.has(id)) queue(id, list, true);
        store.set(list, [...new Set([...local, ...there])]);
        prev[list] = new Set(store.list(list));
      }
      const mine = Number(store.get('coins', 0)) || 0;
      const best = Math.max(mine, Number(serverCoins) || 0);
      store.set('coins', best);
      if (best > (Number(serverCoins) || 0)) coins = best;
      await flush();
      off = store.onChange(onChange);
    },
    flush,
    stop() {
      off?.(); off = null;
      clearTimeout(timer);
      rows = new Map(); coins = null;
    },
  };
}

// Adaptador para supabase-js
export function supabaseApi(client, uid) {
  const check = ({ data, error }) => { if (error) throw error; return data; };
  return {
    loadLists: async () => check(await client.from('user_games').select('game_id,fav,own,done')) ?? [],
    async saveFlags(list) {
      // Cada grupo lleva las mismas columnas: así solo se cambian las que han cambiado
      const groups = new Map();
      for (const r of list) {
        const k = Object.keys(r).sort().join();
        groups.set(k, [...(groups.get(k) ?? []), { ...r, user_id: uid, updated_at: new Date().toISOString() }]);
      }
      for (const g of groups.values()) check(await client.from('user_games').upsert(g, { onConflict: 'user_id,game_id' }));
    },
    loadCoins: async () => check(await client.from('profiles').select('coins').eq('id', uid).maybeSingle())?.coins ?? 0,
    saveCoins: async n => { check(await client.from('profiles').update({ coins: n }).eq('id', uid)); },
  };
}
