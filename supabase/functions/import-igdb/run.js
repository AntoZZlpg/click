// Importa el catálogo página a página. `igdb(endpoint, body)` y `db` se inyectan:
// la función de Supabase pasa los de verdad y los tests, unos de mentira.
import { transformGame, toHours, gamesQuery } from './transform.js';

export async function resolvePlatforms(igdb) {
  const rows = await igdb('platforms', 'fields id,slug,name; where slug = ("switch","switch-2"); limit 10;');
  if (!rows.some(r => r.slug === 'switch-2')) {
    rows.push(...await igdb('platforms', 'fields id,slug,name; where name = "Nintendo Switch 2"; limit 1;'));
  }
  if (rows.length < 2) throw new Error(`IGDB no devuelve Switch y Switch 2 (encontradas: ${rows.map(r => r.name).join(', ') || 'ninguna'})`);
  return rows.map(({ id, slug, name }) => ({ id, slug, name })).sort((a, b) => a.id - b.id);
}

const flat = (list, key) => {
  const seen = new Map();
  for (const r of list) for (const x of r[key]) seen.set(x.id, x);
  return [...seen.values()];
};

export async function importBatch({ igdb, db, platforms, after = 0, since, limit = 500 }) {
  const page = await igdb('games', gamesQuery({ platforms, after, since, limit }));
  if (!page.length) return { saved: 0, next: after, done: true };
  const next = Math.max(...page.map(g => g.id));
  const done = page.length < limit;

  const rows = page.map(g => transformGame(g, platforms)).filter(Boolean);
  if (!rows.length) return { saved: 0, next, done };
  const ids = rows.map(r => r.game.id);

  const beats = await igdb('game_time_to_beats', `fields game_id,normally,completely; where game_id = (${ids.join(',')}); limit 500;`);
  const hours = new Map(beats.map(b => [b.game_id, toHours(b)]));
  const now = new Date().toISOString();
  const games = rows.map(r => {
    const h = hours.get(r.game.id);
    return { ...r.game, hours_main: h?.hours_main ?? null, hours_complete: h?.hours_complete ?? null, imported_at: now };
  });

  await db.upsert('genres', flat(rows, 'genres'));
  await db.upsert('companies', flat(rows, 'companies'));
  await db.upsert('games', games);
  // Los enlaces se rehacen: si IGDB quita un género o una consola, aquí también desaparece
  for (const t of ['game_platforms', 'game_genres', 'game_companies']) await db.remove(t, 'game_id', ids);
  await db.upsert('game_platforms', rows.flatMap(r => r.platforms));
  await db.upsert('game_genres', rows.flatMap(r => r.gameGenres));
  await db.upsert('game_companies', rows.flatMap(r => r.gameCompanies));
  return { saved: rows.length, next, done };
}

// Una pasada: sigue donde lo dejó la anterior y para antes de que se acabe el tiempo
// (las funciones de Supabase tienen un límite). `since` = solo lo cambiado desde entonces.
export async function runImport({ igdb, db, platforms, state, limit = 500, now = Date.now, deadline }) {
  let after = state.after_id ?? 0;
  const since = state.since ?? null;
  const runStarted = state.run_started ?? Math.floor(now() / 1000);
  let saved = 0;
  while (now() < deadline) {
    const r = await importBatch({ igdb, db, platforms, after, since, limit });
    saved += r.saved;
    after = r.next;
    if (r.done) {
      await db.refreshCatalog?.(); // la web lee el catálogo ya calculado
      await db.saveState({ after_id: 0, since: runStarted, run_started: null, finished: true });
      return { saved, done: true, after_id: 0 };
    }
    await db.saveState({ after_id: after, since, run_started: runStarted });
  }
  return { saved, done: false, after_id: after };
}
