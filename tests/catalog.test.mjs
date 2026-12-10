import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog, fromRow, coverSrc } from '../js/catalog.js';

const URL_ = 'https://demo.supabase.co';
const KEY = 'sb_publishable_demo';
const row = (id, extra = {}) => ({
  id, slug: `juego-${id}`, title: `Juego ${id}`, first_release: '2023-05-12', year: 2023, cover_id: `co${id}`,
  critic_score: 90, user_score: 88, players_max: 4, hours_main: 12, modes: ['single'],
  platforms: ['switch'], genres: ['Aventura'], developer: 'Estudio', popularity: 100, ...extra,
});

// fetch de mentira: apunta cada petición y responde lo que diga `answer`
function fakeFetch(answer) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: decodeURIComponent(String(url)), headers: init.headers ?? {} });
    const r = answer(decodeURIComponent(String(url)), calls.length);
    if (r instanceof Error) throw r;
    const { body = [], total, status = 200 } = r;
    return new Response(JSON.stringify(body), {
      status, headers: total == null ? {} : { 'content-range': `0-${body.length - 1}/${total}` },
    });
  };
  fn.calls = calls;
  return fn;
}

test('fromRow turns a catalog row into the game the screens draw', () => {
  const g = fromRow(row(119388, { platforms: ['switch-2'], critic_score: null, players_max: null, genres: [] }));
  assert.equal(g.id, '119388');
  assert.equal(g.platform, 'Switch 2');
  assert.deepEqual(g.platforms, ['Switch 2']);
  assert.equal(g.score, null);
  assert.equal(g.players, null);
  assert.deepEqual(g.genres, []);
  assert.equal(g.cover, 'co119388');
  assert.match(g.color, /^#[0-9A-F]{6}$/i);
  assert.deepEqual(fromRow(row(1, { platforms: ['switch', 'switch-2'] })).platforms, ['Switch', 'Switch 2']);
  // Mismo juego, mismos colores siempre
  assert.equal(fromRow(row(5)).color, fromRow(row(5)).color);
});

test('coverSrc asks the IGDB image server for sizes that stay sharp on retina screens', () => {
  assert.deepEqual(coverSrc('co1', 'sm'), {
    src: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1.webp',
    srcset: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1.webp 1x, https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.webp 2x',
  });
  assert.match(coverSrc('co1', 'xs').src, /t_cover_small_2x/);
  assert.match(coverSrc('co1', 'md').srcset, /t_720p\/co1\.webp 2x/);
});

test('page: popular first, with filters, paging and the total count', async () => {
  const fetch = fakeFetch(() => ({ body: [row(1), row(2)], total: 21672 }));
  const cat = createCatalog({ url: URL_, key: KEY, fetch });
  const r = await cat.page({ platform: 'Switch 2', genre: 'Rol', players: 4, offset: 48, limit: 48 });
  assert.equal(r.total, 21672);
  assert.deepEqual(r.games.map(g => g.id), ['1', '2']);
  const { url, headers } = fetch.calls[0];
  assert.match(url, /^https:\/\/demo\.supabase\.co\/rest\/v1\/catalog\?/);
  assert.match(url, /platforms=cs\.\{switch-2\}/);
  assert.match(url, /genres=cs\.\{"Rol"\}/);
  assert.match(url, /players_max=gte\.4/);
  assert.match(url, /order=popularity\.desc,id\.asc/);
  assert.match(url, /offset=48&limit=48/);
  assert.equal(headers.apikey, KEY);
  assert.equal(headers.Prefer, 'count=exact');
  assert.equal(cat.mode, 'remote');
});

test('page: sorting by score or date, and only games already out for «más recientes»', async () => {
  const fetch = fakeFetch(() => ({ body: [], total: 0 }));
  const cat = createCatalog({ url: URL_, key: KEY, fetch, today: () => '2026-12-10' });
  await cat.page({ sort: 'score' });
  await cat.page({ sort: 'year' });
  assert.match(fetch.calls[0].url, /order=critic_score\.desc\.nullslast,popularity\.desc/);
  assert.match(fetch.calls[1].url, /order=first_release\.desc\.nullslast/);
  assert.match(fetch.calls[1].url, /first_release=lte\.2026-12-10/);
});

test('page with words uses the typo-tolerant search and keeps the filters', async () => {
  const fetch = fakeFetch(() => ({ body: [row(7)], total: 1 }));
  const cat = createCatalog({ url: URL_, key: KEY, fetch });
  const r = await cat.page({ q: 'zleda', platform: 'Switch' });
  assert.equal(r.total, 1);
  assert.match(fetch.calls[0].url, /\/rest\/v1\/rpc\/search_games\?q=zleda&lim=100/);
  assert.match(fetch.calls[0].url, /platforms=cs\.\{switch\}/);
  assert.doesNotMatch(fetch.calls[0].url, /order=/);
});

test('get brings the full sheet: Spanish description first, then the IGDB summary', async () => {
  const fetch = fakeFetch(u => (u.includes('/catalog?')
    ? { body: [row(9)] }
    : { body: [{ summary_en: 'English.', blurb_es: 'En español.', artwork_ids: ['ar1'], screenshot_ids: [], hours_complete: 30 }] }));
  const cat = createCatalog({ url: URL_, key: KEY, fetch });
  const g = await cat.get('9');
  assert.equal(g.blurb, 'En español.');
  assert.equal(g.art, 'ar1');
  assert.equal(g.hoursAll, 30);
  assert.equal(cat.peek('9').title, 'Juego 9');
  // Sin descripción propia: el resumen de IGDB
  const f2 = fakeFetch(u => (u.includes('/catalog?') ? { body: [row(9)] } : { body: [{ summary_en: 'English.', blurb_es: null, artwork_ids: [] }] }));
  assert.equal((await createCatalog({ url: URL_, key: KEY, fetch: f2 }).get('9')).blurb, 'English.');
});

test('many, similar and random', async () => {
  const fetch = fakeFetch(u => {
    if (u.includes('id=in.')) return { body: [row(2), row(1)] };
    if (u.includes('id=neq.')) return { body: [row(3), row(4)] };
    return { body: [row(8)], total: 500 };
  });
  const cat = createCatalog({ url: URL_, key: KEY, fetch, random: () => 0.5 });
  assert.deepEqual((await cat.many(['1', '2'])).map(g => g.id), ['1', '2'], 'in the order asked');
  assert.deepEqual(await cat.many([]), []);
  const sim = await cat.similar(fromRow(row(1)));
  assert.deepEqual(sim.map(g => g.id), ['3', '4']);
  assert.match(fetch.calls.at(-1).url, /genres=cs\.\{"Aventura"\}&id=neq\.1/);
  const pick = await cat.random({ platform: 'Switch' });
  assert.equal(pick.id, '8');
  assert.match(fetch.calls.at(-1).url, /offset=250&limit=1/);
});

test('without connection it falls back to the games bundled with the site', async () => {
  const fetch = fakeFetch(() => new TypeError('Failed to fetch'));
  const modes = [];
  const cat = createCatalog({ url: URL_, key: KEY, fetch, onMode: m => modes.push(m) });
  const r = await cat.page({ q: 'zelda' });
  assert.equal(cat.mode, 'local');
  assert.deepEqual(modes, ['local']);
  assert.ok(r.total >= 3 && r.games.every(g => /zelda/i.test(g.title)));
  // Ya no vuelve a intentarlo con cada petición
  await cat.page({});
  assert.equal(fetch.calls.length, 1);
  // Sin conexión los juegos llevan el mismo número que en el catálogo, así las listas sirven en los dos casos
  const g = await cat.get('7346');
  assert.equal(g.title, 'The Legend of Zelda: Breath of the Wild');
  assert.equal(await cat.get('botw'), null);
  assert.ok((await cat.page({})).games.every(x => /^\d+$/.test(x.id)));
  assert.deepEqual((await cat.genres()).includes('Aventura'), true);
});

test('with no Supabase configured it uses the bundled games straight away', async () => {
  const cat = createCatalog({ url: '', key: '' });
  const r = await cat.page({ platform: 'Switch 2' });
  assert.equal(cat.mode, 'local');
  assert.ok(r.games.length > 0 && r.games.every(g => g.platform === 'Switch 2'));
});

test('featured: the most popular games released in the last years, nothing still to come', async () => {
  const fetch = fakeFetch(() => ({ body: [row(1)], total: 1 }));
  const cat = createCatalog({ url: URL_, key: KEY, fetch, today: () => '2026-12-10' });
  const games = await cat.featured(12);
  assert.equal(games.length, 1);
  const u = fetch.calls[0].url;
  assert.match(u, /first_release=gte\.2023-12-10&first_release=lte\.2026-12-10/);
  assert.match(u, /order=popularity\.desc/);
  assert.match(u, /limit=12/);
  // Sin conexión: los mejor valorados de la web
  const off = createCatalog({ url: '', key: '' });
  assert.equal((await off.featured(3)).length, 3);
});
