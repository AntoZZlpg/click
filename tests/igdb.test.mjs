import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transformGame, toHours, coverURL, precision, gamesQuery } from '../supabase/functions/import-igdb/transform.js';

const SWITCH = 130, SWITCH2 = 508;
const PLATFORMS = [SWITCH, SWITCH2];
const day = iso => Date.parse(`${iso}T00:00:00Z`) / 1000;

// Un juego tal como lo devuelve IGDB (con los campos expandidos que pedimos)
const totk = {
  id: 119388, name: 'The Legend of Zelda: Tears of the Kingdom', slug: 'the-legend-of-zelda-tears-of-the-kingdom',
  summary: 'An epic adventure across the land and skies of Hyrule.', game_type: 0,
  first_release_date: day('2023-05-12'), updated_at: 1765000000,
  url: 'https://www.igdb.com/games/the-legend-of-zelda-tears-of-the-kingdom',
  cover: { id: 1, image_id: 'co5vmg' },
  artworks: [{ id: 2, image_id: 'ar1' }], screenshots: [{ id: 3, image_id: 'sc1' }, { id: 4, image_id: 'sc2' }],
  aggregated_rating: 96.4, aggregated_rating_count: 34, rating: 91.2, rating_count: 800,
  genres: [{ id: 31, slug: 'adventure', name: 'Adventure' }, { id: 12, slug: 'role-playing-rpg', name: 'Role-playing (RPG)' }],
  game_modes: [{ id: 1, slug: 'single-player' }],
  involved_companies: [
    { company: { id: 70, name: 'Nintendo EPD Production Group No. 3' }, developer: true, publisher: false },
    { company: { id: 70, name: 'Nintendo EPD Production Group No. 3' }, developer: true, publisher: false },
    { company: { id: 1, name: 'Nintendo' }, developer: false, publisher: true },
  ],
  platforms: [{ id: SWITCH }, { id: 6 }],
  release_dates: [
    { platform: SWITCH, date: day('2023-05-12'), date_format: 0, release_region: 8 },
    { platform: 6, date: day('2030-01-01'), date_format: 0, release_region: 8 },
  ],
};

test('a Switch game becomes a games row with its platforms, genres and companies', () => {
  const r = transformGame(totk, PLATFORMS);
  assert.deepEqual(r.game, {
    id: 119388, slug: 'the-legend-of-zelda-tears-of-the-kingdom', title: 'The Legend of Zelda: Tears of the Kingdom',
    summary_en: 'An epic adventure across the land and skies of Hyrule.', first_release: '2023-05-12', game_type: 0,
    cover_id: 'co5vmg', artwork_ids: ['ar1'], screenshot_ids: ['sc1', 'sc2'],
    critic_score: 96, critic_count: 34, user_score: 91, user_count: 800,
    players_max: 1, modes: ['single'],
    igdb_url: 'https://www.igdb.com/games/the-legend-of-zelda-tears-of-the-kingdom',
    igdb_updated_at: new Date(1765000000 * 1000).toISOString(),
    parent_id: null,
  });
  // Solo las consolas que nos interesan, con su fecha
  assert.deepEqual(r.platforms, [{ game_id: 119388, platform_id: SWITCH, release_date: '2023-05-12', date_precision: 'day' }]);
  assert.deepEqual(r.genres, [
    { id: 31, slug: 'adventure', name_en: 'Adventure', name_es: 'Aventura' },
    { id: 12, slug: 'role-playing-rpg', name_en: 'Role-playing (RPG)', name_es: 'Rol' },
  ]);
  assert.deepEqual(r.gameGenres, [{ game_id: 119388, genre_id: 31 }, { game_id: 119388, genre_id: 12 }]);
  // Sin repetir compañías
  assert.deepEqual(r.companies, [{ id: 70, name: 'Nintendo EPD Production Group No. 3' }, { id: 1, name: 'Nintendo' }]);
  assert.deepEqual(r.gameCompanies, [
    { game_id: 119388, company_id: 70, role: 'developer' },
    { game_id: 119388, company_id: 1, role: 'publisher' },
  ]);
});

test('DLC, bundles and packs are left out; remasters and ports stay', () => {
  for (const t of [1, 3, 13, 14]) assert.equal(transformGame({ ...totk, game_type: t }, PLATFORMS), null, `type ${t}`);
  for (const t of [0, 4, 8, 9, 10, 11]) assert.ok(transformGame({ ...totk, game_type: t }, PLATFORMS), `type ${t}`);
  // Campo antiguo «category» si no viene game_type
  const { game_type, ...old } = totk;
  assert.equal(transformGame({ ...old, category: 1 }, PLATFORMS), null);
  assert.ok(transformGame({ ...old, category: 0 }, PLATFORMS));
});

test('a game with no Switch platform is left out', () => {
  assert.equal(transformGame({ ...totk, platforms: [{ id: 6 }], release_dates: [] }, PLATFORMS), null);
});

test('release dates: prefers Europe or worldwide, keeps how precise the date is, and upcoming games without a date', () => {
  const g = {
    ...totk, platforms: [{ id: SWITCH2 }],
    release_dates: [
      { platform: SWITCH2, date: day('2027-03-01'), date_format: 0, release_region: 2 },   // América
      { platform: SWITCH2, date: day('2027-03-04'), date_format: 0, release_region: 1 },   // Europa
    ],
  };
  assert.deepEqual(transformGame(g, PLATFORMS).platforms, [{ game_id: 119388, platform_id: SWITCH2, release_date: '2027-03-04', date_precision: 'day' }]);
  const tbd = { ...totk, first_release_date: undefined, platforms: [{ id: SWITCH2 }], release_dates: [{ platform: SWITCH2, date_format: 7, release_region: 8 }] };
  const r = transformGame(tbd, PLATFORMS);
  assert.deepEqual(r.platforms, [{ game_id: 119388, platform_id: SWITCH2, release_date: null, date_precision: 'tbd' }]);
  assert.equal(r.game.first_release, null);
  // Campos antiguos: category y region
  const old = { ...totk, release_dates: [{ platform: SWITCH, date: day('2027-06-01'), category: 1, region: 8 }] };
  assert.equal(transformGame(old, PLATFORMS).platforms[0].date_precision, 'month');
});

test('precision maps IGDB date formats', () => {
  assert.deepEqual([0, 1, 2, 3, 6, 7, undefined].map(precision), ['day', 'month', 'year', 'quarter', 'quarter', 'tbd', 'day']);
});

test('players and modes come from game modes and multiplayer modes on our platforms', () => {
  const party = {
    ...totk,
    game_modes: [{ slug: 'single-player' }, { slug: 'multiplayer' }, { slug: 'co-operative' }, { slug: 'split-screen' }],
    multiplayer_modes: [{ platform: SWITCH, offlinemax: 4, onlinemax: 8 }, { platform: 6, offlinemax: 64 }],
  };
  const g = transformGame(party, PLATFORMS).game;
  assert.equal(g.players_max, 8);
  assert.deepEqual(g.modes, ['single', 'multi', 'coop', 'local']);
  // Multijugador sin número conocido: no se inventa
  assert.equal(transformGame({ ...totk, game_modes: [{ slug: 'multiplayer' }] }, PLATFORMS).game.players_max, null);
});

test('scores are rounded and missing ones stay empty', () => {
  const { aggregated_rating, aggregated_rating_count, rating, rating_count, ...bare } = totk;
  const g = transformGame(bare, PLATFORMS).game;
  assert.equal(g.critic_score, null);
  assert.equal(g.user_score, null);
});

test('toHours turns time to beat (seconds) into hours', () => {
  assert.deepEqual(toHours({ game_id: 1, normally: 216000, completely: 540000 }), { id: 1, hours_main: 60, hours_complete: 150 });
  assert.deepEqual(toHours({ game_id: 2, normally: 1800 }), { id: 2, hours_main: 1, hours_complete: null });
  assert.deepEqual(toHours({ game_id: 3 }), { id: 3, hours_main: null, hours_complete: null });
});

test('coverURL serves the largest sizes from the IGDB image CDN', () => {
  assert.equal(coverURL('co5vmg'), 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co5vmg.webp');
  assert.equal(coverURL('co5vmg', '1080p'), 'https://images.igdb.com/igdb/image/upload/t_1080p/co5vmg.webp');
  assert.equal(coverURL(null), null);
});

test('gamesQuery pages by id over our platforms', () => {
  const q = gamesQuery({ platforms: PLATFORMS, after: 500, limit: 500 });
  assert.match(q, /^fields .*name.*cover\.image_id/);
  assert.match(q, /where platforms = \(130,508\) & id > 500;/);
  assert.match(q, /sort id asc;/);
  assert.match(q, /limit 500;/);
  assert.match(gamesQuery({ platforms: PLATFORMS, since: 1700000000 }), /updated_at > 1700000000/);
});

// ——— El importador, con IGDB y la base de datos de mentira ———
import { importBatch, resolvePlatforms } from '../supabase/functions/import-igdb/run.js';

function fakeDB() {
  const calls = [];
  return {
    calls,
    upsert: async (table, rows) => { calls.push(['upsert', table, rows]); },
    remove: async (table, column, ids) => { calls.push(['remove', table, column, ids]); },
  };
}

test('resolvePlatforms finds Switch and Switch 2 by slug and falls back to the name', async () => {
  const asked = [];
  const igdb = async (endpoint, body) => {
    asked.push(body);
    if (body.includes('where slug')) return [{ id: SWITCH, slug: 'switch', name: 'Nintendo Switch' }];
    return [{ id: SWITCH2, slug: 'nintendo-switch-2', name: 'Nintendo Switch 2' }];
  };
  const rows = await resolvePlatforms(igdb);
  assert.deepEqual(rows.map(r => r.id), [SWITCH, SWITCH2]);
  assert.equal(asked.length, 2);
  await assert.rejects(resolvePlatforms(async () => []), /Switch/);
});

test('importBatch saves a page: lookups first, then games with their hours, then fresh links', async () => {
  const db = fakeDB();
  const dlc = { ...totk, id: 2, slug: 'dlc', game_type: 1 };
  const igdb = async (endpoint, body) => {
    if (endpoint === 'games') { assert.match(body, /id > 0;/); return [totk, dlc]; }
    if (endpoint === 'game_time_to_beats') {
      assert.match(body, /where game_id = \(119388\)/);
      return [{ game_id: 119388, normally: 216000, completely: 540000 }];
    }
    throw new Error(endpoint);
  };
  const r = await importBatch({ igdb, db, platforms: PLATFORMS, after: 0, limit: 2 });
  assert.deepEqual(r, { saved: 1, next: 119388, done: false });
  assert.deepEqual(db.calls.map(c => c.slice(0, 2).join(' ')), [
    'upsert genres', 'upsert companies', 'upsert games',
    'remove game_platforms', 'remove game_genres', 'remove game_companies',
    'upsert game_platforms', 'upsert game_genres', 'upsert game_companies',
  ]);
  const game = db.calls[2][2][0];
  assert.equal(game.hours_main, 60);
  assert.equal(game.hours_complete, 150);
  assert.ok(game.imported_at);
  assert.equal('blurb_es' in game, false, 'our Spanish blurbs are never overwritten');
  assert.deepEqual(db.calls[3].slice(2), ['game_id', [119388]]);
});

test('importBatch stops when IGDB runs out of games', async () => {
  const db = fakeDB();
  const r = await importBatch({ igdb: async () => [], db, platforms: PLATFORMS, after: 9e5 });
  assert.deepEqual(r, { saved: 0, next: 9e5, done: true });
  assert.equal(db.calls.length, 0);
  // Una página corta también es la última, aunque toda sea DLC
  const dlcOnly = async e => (e === 'games' ? [{ ...totk, id: 7, game_type: 1 }] : []);
  assert.deepEqual(await importBatch({ igdb: dlcOnly, db, platforms: PLATFORMS, after: 0 }), { saved: 0, next: 7, done: true });
});

import { runImport } from '../supabase/functions/import-igdb/run.js';

test('runImport goes page by page, remembers where it is, and stops before running out of time', async () => {
  const saves = [];
  const pages = { 0: [{ ...totk, id: 10 }, { ...totk, id: 20, slug: 'b' }], 20: [{ ...totk, id: 30, slug: 'c' }] };
  const igdb = async (e, body) => (e === 'games' ? pages[body.match(/id > (\d+)/)[1]] ?? [] : []);
  const db = { ...fakeDB(), saveState: async s => { saves.push(s); } };
  let clock = 1000;
  const r = await runImport({ igdb, db, platforms: PLATFORMS, state: { after_id: 0, since: null }, limit: 2, now: () => clock, deadline: 5000 });
  assert.deepEqual(r, { saved: 3, done: true, after_id: 0 });
  assert.deepEqual(saves.at(0), { after_id: 20, since: null, run_started: 1 });
  // Al terminar, la próxima vez solo pedirá lo que ha cambiado desde que empezó esta
  assert.deepEqual(saves.at(-1), { after_id: 0, since: 1, run_started: null, finished: true });

  // Sin tiempo: se para tras la primera página y deja apuntado dónde seguir
  saves.length = 0;
  const slow = { ...db, upsert: async () => { clock += 4000; } };
  const r2 = await runImport({ igdb, db: slow, platforms: PLATFORMS, state: { after_id: 0, since: null }, limit: 2, now: () => clock, deadline: clock + 3000 });
  assert.deepEqual(r2, { saved: 2, done: false, after_id: 20 });
  assert.deepEqual(saves, [{ after_id: 20, since: null, run_started: 1 }]);
});

test('runImport continues an unfinished run with the same start time and update window', async () => {
  const saves = [];
  const seen = [];
  const igdb = async (e, body) => { if (e === 'games') seen.push(body); return []; };
  const db = { ...fakeDB(), saveState: async s => { saves.push(s); } };
  await runImport({ igdb, db, platforms: PLATFORMS, state: { after_id: 500, since: 1700000000, run_started: 1765000000 }, now: () => 0, deadline: 1 });
  assert.match(seen[0], /id > 500 & updated_at > 1700000000/);
  assert.deepEqual(saves, [{ after_id: 0, since: 1765000000, run_started: null, finished: true }]);
});

test('placeholder numbers (99999 players, absurd hours) are treated as unknown', () => {
  const mmo = { ...totk, game_modes: [{ slug: 'multiplayer' }], multiplayer_modes: [{ platform: SWITCH, onlinemax: 99999, offlinemax: 4 }] };
  assert.equal(transformGame(mmo, PLATFORMS).game.players_max, 4);
  const only = { ...mmo, multiplayer_modes: [{ platform: SWITCH, onlinemax: 99999 }] };
  assert.equal(transformGame(only, PLATFORMS).game.players_max, null);
  assert.deepEqual(toHours({ game_id: 1, normally: 3600 * 40000, completely: 3600 * 2000 }), { id: 1, hours_main: null, hours_complete: 2000 });
});

test('a special edition remembers its main game', () => {
  assert.equal(transformGame({ ...totk, version_parent: 7346 }, PLATFORMS).game.parent_id, 7346);
  assert.equal(transformGame({ ...totk, version_parent: { id: 7346 } }, PLATFORMS).game.parent_id, 7346);
  assert.match(gamesQuery({ platforms: PLATFORMS }), /version_parent/);
});

test('when a run finishes, the catalog is rebuilt once', async () => {
  let refreshed = 0;
  const db = { ...fakeDB(), saveState: async () => {}, refreshCatalog: async () => { refreshed++; } };
  const pages = { 0: [{ ...totk, id: 10 }] };
  const igdb = async (e, body) => (e === 'games' ? pages[body.match(/id > (\d+)/)[1]] ?? [] : []);
  await runImport({ igdb, db, platforms: PLATFORMS, state: { after_id: 0 }, limit: 5, now: () => 0, deadline: 1 });
  assert.equal(refreshed, 1);
  // Si no termina, no se rehace todavía
  refreshed = 0;
  await runImport({ igdb: async e => (e === 'games' ? [{ ...totk, id: 1 }, { ...totk, id: 2, slug: 'b' }] : []), db, platforms: PLATFORMS, state: { after_id: 0 }, limit: 2, now: () => 5, deadline: 1 });
  assert.equal(refreshed, 0);
});
