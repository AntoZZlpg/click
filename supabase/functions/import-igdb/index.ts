// Función de Supabase: trae el catálogo de Switch y Switch 2 desde IGDB.
// La llama pg_cron cada semana (y se vuelve a llamar sola hasta terminar).
// Secretos: TWITCH_CLIENT_ID y TWITCH_CLIENT_SECRET (los pone el dueño en Supabase).
// IMPORT_SECRET: contraseña que solo conocen esta función y pg_cron (en Vault).
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase.
import { resolvePlatforms, runImport } from './run.js';

const need = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`Falta el secreto ${k}`);
  return v;
};
const IGDB_URL = Deno.env.get('IGDB_URL') ?? 'https://api.igdb.com/v4';
const TOKEN_URL = Deno.env.get('TWITCH_TOKEN_URL') ?? 'https://id.twitch.tv/oauth2/token';
const BUDGET_MS = Number(Deno.env.get('IMPORT_BUDGET_MS') ?? 110_000); // el límite de Supabase es 150 s
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function twitchToken(id: string, secret: string) {
  const q = new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' });
  const res = await fetch(`${TOKEN_URL}?${q}`, { method: 'POST' });
  if (!res.ok) throw new Error(`Twitch no da acceso (${res.status}: ${(await res.text()).slice(0, 200)}): revisa TWITCH_CLIENT_ID y TWITCH_CLIENT_SECRET`);
  return (await res.json()).access_token as string;
}

// IGDB admite 4 peticiones por segundo
function igdbClient(clientId: string, token: string) {
  let last = 0;
  return async (endpoint: string, body: string) => {
    for (let tries = 0; ; tries++) {
      const wait = last + 260 - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      const res = await fetch(`${IGDB_URL}/${endpoint}`, {
        method: 'POST', body,
        headers: { 'Client-ID': clientId, Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      if (res.ok) return await res.json();
      if ((res.status === 429 || res.status >= 500) && tries < 4) { await sleep(1000 * 2 ** tries); continue; }
      throw new Error(`IGDB ${endpoint} respondió ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
  };
}

function dbClient(url: string, key: string) {
  const rest = async (path: string, init: RequestInit) => {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...init.headers },
    });
    if (!res.ok) throw new Error(`Base de datos, ${init.method} ${path.split('?')[0]}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  };
  return {
    async upsert(table: string, rows: unknown[]) {
      for (let i = 0; i < rows.length; i += 500) {
        await rest(table, {
          method: 'POST', body: JSON.stringify(rows.slice(i, i + 500)),
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        });
      }
    },
    async remove(table: string, column: string, ids: number[]) {
      if (ids.length) await rest(`${table}?${column}=in.(${ids.join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    },
    async saveState(s: { after_id: number; since: number | null; run_started: number | null; finished?: boolean }) {
      const row: Record<string, unknown> = { after_id: s.after_id, since: s.since, run_started: s.run_started, updated_at: new Date().toISOString() };
      if (s.finished) row.finished_at = row.updated_at;
      await rest('import_state?id=eq.1', { method: 'PATCH', body: JSON.stringify(row), headers: { Prefer: 'return=minimal' } });
    },
    async refreshCatalog() {
      await rest('rpc/refresh_catalog', { method: 'POST', body: '{}' });
    },
    async state() {
      const res = await fetch(`${url}/rest/v1/import_state?id=eq.1&select=*`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
      if (!res.ok) throw new Error(`No se puede leer import_state: ${res.status}`);
      return (await res.json())[0];
    },
  };
}

Deno.serve(async req => {
  const started = Date.now();
  try {
    const url = need('SUPABASE_URL'), key = need('SUPABASE_SERVICE_ROLE_KEY');
    // Solo el propio servidor puede lanzar la importación: pg_cron manda la contraseña guardada en Vault
    const secret = need('IMPORT_SECRET');
    if (req.headers.get('x-import-secret') !== secret) return new Response('No autorizado', { status: 401 });
    const opts = await req.json().catch(() => ({}));

    const db = dbClient(url, key);
    const igdb = igdbClient(need('TWITCH_CLIENT_ID'), await twitchToken(need('TWITCH_CLIENT_ID'), need('TWITCH_CLIENT_SECRET')));
    const platforms = await resolvePlatforms(igdb);
    await db.upsert('platforms', platforms);

    let state = await db.state();
    if (opts.full) state = { after_id: 0, since: null, run_started: null }; // empezar de cero: todo el catálogo
    const result = await runImport({ igdb, db, platforms: platforms.map((p: { id: number }) => p.id), state, deadline: started + BUDGET_MS });

    // Sin terminar: se vuelve a llamar a sí misma y sigue donde lo dejó
    if (!result.done && opts.chain !== false) {
      const self = Deno.env.get('SELF_URL') ?? `${url}/functions/v1/import-igdb`;
      const again = fetch(self, { method: 'POST', headers: { 'x-import-secret': secret, 'Content-Type': 'application/json' }, body: '{}' });
      // @ts-ignore EdgeRuntime existe en Supabase
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(again); else await again;
    }
    return Response.json({ ...result, platforms, seconds: Math.round((Date.now() - started) / 1000) });
  } catch (err) {
    console.error(err);
    return Response.json({ error: String((err as Error).message ?? err) }, { status: 500 });
  }
});
