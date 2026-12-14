// Comprobación diaria de que la web funciona (la lanza .github/workflows/vigilancia.yml).
// Abre la portada y pregunta a Supabase como un visitante sin cuenta. Si algo falla tres veces
// seguidas, termina con error y GitHub manda un correo. De paso, mantiene activo el proyecto
// gratuito de Supabase (se pausa tras una semana sin peticiones).
//   node scripts/vigilar.mjs            (SITE_URL cambia la dirección de la web)

const TRIES = 3;

async function attempt(check, wait) {
  let last = '';
  for (let i = 1; i <= TRIES; i++) {
    try {
      last = await check();
      if (!last) return '';
    } catch (err) {
      last = err?.message || String(err);
    }
    if (i < TRIES) await wait(20_000 * i);
  }
  return last;
}

export async function vigilar({ fetch = globalThis.fetch, site, supabase, key, wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const get = async (url, opts) => {
    const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(20_000) });
    return { status: res.status, ok: res.ok, text: await res.text() };
  };
  const json = text => { try { return JSON.parse(text); } catch { return null; } };

  const checks = [
    ['La web', async () => {
      const r = await get(`${site}/`);
      if (!r.ok) return `respondió ${r.status}`;
      if (!r.text.includes('CLICK!')) return 'la portada no es la de CLICK!';
      return '';
    }],
    ['El buscador', async () => {
      const r = await get(`${supabase}/rest/v1/rpc/search_games?q=zelda&lim=5&select=id,title`, { headers });
      if (!r.ok) return `respondió ${r.status}`;
      const rows = json(r.text);
      if (!Array.isArray(rows) || !rows.length) return 'no encontró nada al buscar «zelda»';
      return '';
    }],
    ['El catálogo', async () => {
      const r = await get(`${supabase}/rest/v1/catalog?select=id&limit=1`, { headers });
      if (!r.ok) return `respondió ${r.status}`;
      const rows = json(r.text);
      if (!Array.isArray(rows) || !rows.length) return 'está vacío';
      return '';
    }],
  ];

  const problems = [];
  for (const [name, check] of checks) {
    const why = await attempt(check, wait);
    if (why) problems.push(`${name}: ${why}`);
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { SUPABASE_URL, SUPABASE_KEY, SITE_HOST } = await import('../js/config.js');
  const site = process.env.SITE_URL || `https://${SITE_HOST}`;
  const problems = await vigilar({ site, supabase: SUPABASE_URL, key: SUPABASE_KEY });
  if (problems.length) {
    console.error(`Algo falla en ${site}:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`Todo bien en ${site}: la web, el buscador y el catálogo responden.`);
}
