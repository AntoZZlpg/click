const PREFIX = 'click.';

function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function createStore(storage = defaultStorage()) {
  const mem = new Map();
  const listeners = new Set();

  function read(key, fallback) {
    if (mem.has(key)) return mem.get(key);
    let val = fallback;
    try {
      const raw = storage?.getItem(PREFIX + key);
      if (raw != null) val = JSON.parse(raw);
    } catch { /* bloqueado o corrupto: usamos el valor por defecto */ }
    mem.set(key, val);
    return val;
  }

  function write(key, val) {
    mem.set(key, val);
    for (const fn of listeners) { try { fn(key, val); } catch (err) { console.error(err); } }
    try { storage?.setItem(PREFIX + key, JSON.stringify(val)); } catch { /* sin persistencia */ }
  }

  const arr = key => {
    const v = read(key, []);
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  };

  return {
    has: (list, id) => arr(list).includes(id),
    list: list => [...arr(list)],
    toggle(list, id) {
      const cur = arr(list);
      const on = !cur.includes(id);
      write(list, on ? [...cur, id] : cur.filter(x => x !== id));
      return on;
    },
    compare: () => [...arr('compare')],
    addCompare(id) {
      const next = [...arr('compare').filter(x => x !== id), id].slice(-2);
      write('compare', next);
      return [...next];
    },
    removeCompare: id => write('compare', arr('compare').filter(x => x !== id)),
    clearCompare: () => write('compare', []),
    // Los juegos pasaron de nombres propios ('botw') a los números del catálogo: se cambian una sola vez
    renameIds(map) {
      if (read('ids', 1) >= 2) return false;
      for (const key of ['fav', 'own', 'done', 'recent', 'compare']) {
        const cur = arr(key);
        if (cur.length) write(key, [...new Set(cur.map(id => map[id] ?? id))]);
      }
      write('ids', 2);
      return true;
    },
    // Avisa de cada cambio (lo usa la cuenta para guardar en la nube); devuelve cómo dejar de escuchar
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get: (key, fallback) => read(key, fallback),
    set: (key, val) => write(key, val),
  };
}
