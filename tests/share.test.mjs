// La página que ven WhatsApp, Telegram o X al compartir el enlace de un juego (api/juego.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../api/juego.mjs';
import { gameHash, gamePath } from '../js/links.js';

const ORIGIN = 'https://click.example';
const card = (extra = {}) => ({
  id: 338000, title: 'Mario Kart <World> "Deluxe"', year: 2025, platforms: ['switch-2'], genres: ['Carreras'],
  critic_score: 92, players_max: 24, cover_id: 'co9abc', ...extra,
});

function fakeFetch({ cards = [card()], more = [{ artwork_ids: ['ar77'], screenshot_ids: [] }], fail = false } = {}) {
  const calls = [];
  const fn = async url => {
    calls.push(String(url));
    if (fail) throw new Error('sin red');
    const body = String(url).includes('/rest/v1/catalog') ? cards : more;
    return new Response(JSON.stringify(body), { status: 200 });
  };
  fn.calls = calls;
  return fn;
}
const meta = (html, prop) => html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`))?.[1];

test('links: the address bar keeps the #juego hash, sharing uses a /juego path', () => {
  const g = { id: '338000', title: 'Pokémon Legends: Z-A' };
  assert.equal(gameHash(g), '#juego/338000-pokemon-legends-z-a');
  assert.equal(gamePath(g), '/juego/338000-pokemon-legends-z-a');
});

test('a shared game shows its name, a short line and its artwork, then opens the game', async () => {
  const fetch = fakeFetch();
  const res = await handle(new Request(`${ORIGIN}/api/juego?game=338000-mario-kart-world`), { fetch });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('cache-control'), /s-maxage/);
  const html = await res.text();
  assert.equal(meta(html, 'og:title'), 'Mario Kart &lt;World&gt; &quot;Deluxe&quot; · CLICK!');
  assert.match(meta(html, 'og:description'), /Switch 2.*2025.*Carreras.*92/);
  assert.equal(meta(html, 'og:image'), 'https://images.igdb.com/igdb/image/upload/t_1080p/ar77.jpg');
  assert.equal(meta(html, 'twitter:card'), 'summary_large_image');
  assert.equal(meta(html, 'og:url'), `${ORIGIN}/juego/338000-mario-kart-world-deluxe`);
  assert.ok(html.includes(`${ORIGIN}/#juego/338000-mario-kart-world-deluxe`), 'goes on to the game');
  assert.doesNotMatch(html, /<World>/, 'the title is escaped');
  assert.ok(fetch.calls.every(u => u.includes('id=eq.338000')));
});

test('a game with no artwork uses its cover', async () => {
  const res = await handle(new Request(`${ORIGIN}/api/juego?game=338000`), { fetch: fakeFetch({ more: [{ artwork_ids: [], screenshot_ids: [] }] }) });
  const html = await res.text();
  assert.equal(meta(html, 'og:image'), 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co9abc.jpg');
  assert.equal(meta(html, 'twitter:card'), 'summary');
});

test('an unknown or malformed game goes to the catalog, without asking the database for nonsense', async () => {
  const missing = await handle(new Request(`${ORIGIN}/api/juego?game=999`), { fetch: fakeFetch({ cards: [] }) });
  assert.equal(missing.status, 404);
  assert.ok((await missing.text()).includes(`${ORIGIN}/#juegos`));
  const fetch = fakeFetch();
  const bad = await handle(new Request(`${ORIGIN}/api/juego?game=1;drop`), { fetch });
  assert.equal(bad.status, 404);
  assert.equal(fetch.calls.length, 0);
});

test('if the database is down the link still opens the game', async () => {
  const res = await handle(new Request(`${ORIGIN}/api/juego?game=338000-mario-kart-world`), { fetch: fakeFetch({ fail: true }) });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.equal(meta(html, 'og:image'), `${ORIGIN}/assets/social.png`);
  assert.ok(html.includes(`${ORIGIN}/#juego/338000-mario-kart-world`));
});
