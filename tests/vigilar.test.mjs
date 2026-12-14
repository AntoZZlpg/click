// Comprobación diaria (scripts/vigilar.mjs): abre la web y pregunta a Supabase como lo haría un visitante.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vigilar } from '../scripts/vigilar.mjs';

const SITE = 'https://web.ejemplo';
const DB = 'https://db.ejemplo';
const KEY = 'clave-publica';

// Una red de mentira: cada dirección contesta lo que diga «routes» (o una función, para cambiar entre intentos)
function fakeFetch(routes) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers ?? {} });
    const key = Object.keys(routes).find(k => url.startsWith(k));
    let r = key ? routes[key] : { status: 404, body: '' };
    if (typeof r === 'function') r = r();
    if (r instanceof Error) throw r;
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => text };
  };
  return { fetch, calls };
}

const healthy = () => ({
  [`${SITE}/`]: { status: 200, body: '<title>CLICK! Buscador de juegos</title>' },
  [`${DB}/rest/v1/rpc/search_games`]: { status: 200, body: [{ id: 1, title: 'Zelda' }] },
  [`${DB}/rest/v1/catalog`]: { status: 200, body: [{ id: 1 }] },
});
const run = (routes, extra = {}) => {
  const net = fakeFetch(routes);
  return vigilar({ fetch: net.fetch, site: SITE, supabase: DB, key: KEY, wait: async () => {}, ...extra }).then(problems => ({ problems, calls: net.calls }));
};

test('vigilar: everything answering well gives no problems, and Supabase is asked with the public key', async () => {
  const { problems, calls } = await run(healthy());
  assert.deepEqual(problems, []);
  const db = calls.filter(c => c.url.startsWith(DB));
  assert.ok(db.length >= 2);
  for (const c of db) assert.equal(c.headers.apikey, KEY);
});

test('vigilar: the site down, or a page without CLICK!, is a problem', async () => {
  assert.match((await run({ ...healthy(), [`${SITE}/`]: { status: 500, body: '' } })).problems.join(), /web.*500/i);
  assert.match((await run({ ...healthy(), [`${SITE}/`]: { status: 200, body: 'Página por defecto' } })).problems.join(), /web/i);
});

test('vigilar: a search that fails or finds nothing is a problem (the site would fall back to its small local list)', async () => {
  assert.match((await run({ ...healthy(), [`${DB}/rest/v1/rpc/search_games`]: { status: 503, body: '' } })).problems.join(), /buscador.*503/i);
  assert.match((await run({ ...healthy(), [`${DB}/rest/v1/rpc/search_games`]: { status: 200, body: [] } })).problems.join(), /buscador/i);
  assert.match((await run({ ...healthy(), [`${DB}/rest/v1/catalog`]: { status: 200, body: [] } })).problems.join(), /catálogo/i);
});

test('vigilar: a network error is a problem, not a crash', async () => {
  const { problems } = await run({ ...healthy(), [`${SITE}/`]: new Error('ECONNRESET') });
  assert.match(problems.join(), /web.*ECONNRESET/i);
});

test('vigilar: a hiccup that goes away on the next try is not a problem', async () => {
  let n = 0;
  const { problems } = await run({ ...healthy(), [`${SITE}/`]: () => (++n === 1 ? { status: 502, body: '' } : { status: 200, body: 'CLICK!' }) });
  assert.deepEqual(problems, []);
  assert.equal(n, 2);
});

test('vigilar: three failed tries in a row is a problem, waiting between them', async () => {
  let n = 0; const waits = [];
  const { problems } = await run({ ...healthy(), [`${SITE}/`]: () => { n++; return { status: 502, body: '' }; } }, { wait: async ms => { waits.push(ms); } });
  assert.equal(n, 3);
  assert.equal(waits.length, 2);
  assert.ok(waits.every(ms => ms > 0));
  assert.equal(problems.length, 1);
});
