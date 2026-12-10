// /juego/<id>-<nombre>: la página que leen WhatsApp, Telegram, X… al compartir un juego.
// Lleva el nombre, una línea con lo básico y una imagen del juego, y a las personas
// las manda enseguida a la ficha dentro de la web (/#juego/…).
import { SUPABASE_URL, SUPABASE_KEY } from '../js/config.js';
import { gameHash, gamePath } from '../js/links.js';

const PLATFORM = { switch: 'Switch', 'switch-2': 'Switch 2' };
const IMG = (size, id) => `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.jpg`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function lookup(id, fetch) {
  const ask = async path => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Supabase respondió ${res.status}`);
    return res.json();
  };
  const [cards, more] = await Promise.all([
    ask(`catalog?select=id,title,year,platforms,genres,critic_score,players_max,cover_id&id=eq.${id}`),
    ask(`games?select=artwork_ids,screenshot_ids&id=eq.${id}`),
  ]);
  return cards[0] ? { ...cards[0], ...more[0] } : null;
}

function describe(g) {
  const where = [(g.platforms ?? []).map(p => PLATFORM[p]).filter(Boolean).join(' y '), g.year].filter(Boolean).join(', ');
  return [
    where && `${where}.`,
    g.genres?.length && `${g.genres.slice(0, 3).join(', ')}.`,
    g.critic_score && `Nota de la crítica: ${g.critic_score}.`,
    g.players_max > 1 && `Hasta ${g.players_max} jugadores.`,
    'Búscalo y guárdalo en CLICK!, el buscador de juegos de Switch hecho por fans.',
  ].filter(Boolean).join(' ');
}

function page({ status = 200, title, description, url, image, wide, go }) {
  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="CLICK!">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="${wide ? 'summary_large_image' : 'summary'}">
<meta http-equiv="refresh" content="0; url=${esc(go)}">
<link rel="canonical" href="${esc(url)}">
<script>location.replace(${JSON.stringify(go).replace(/</g, '\\u003c')})</script>
</head>
<body><p><a href="${esc(go)}">Abrir en CLICK!</a></p></body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': status === 200 ? 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800' : 'public, max-age=0, s-maxage=300',
    },
  });
}

/** Responde a /juego/<id>-<nombre> (Vercel lo reescribe a /api/juego?game=…). */
export async function handle(request, { fetch = globalThis.fetch } = {}) {
  const url = new URL(request.url);
  const origin = url.origin;
  const site = {
    title: 'CLICK! — Buscador de juegos',
    description: 'Web de fans para buscar juegos de Switch y Switch 2, guardar favoritos y comparar.',
    image: `${origin}/assets/social.png`, wide: true,
  };
  const m = (url.searchParams.get('game') ?? '').match(/^(\d{1,12})(?:-([a-z0-9-]{0,80}))?$/);
  if (!m) return page({ ...site, status: 404, url: `${origin}/`, go: `${origin}/#juegos` });
  const [, id, slug = ''] = m;

  let g;
  try {
    g = await lookup(id, fetch);
  } catch {
    // Sin base de datos: al menos el enlace sigue abriendo el juego
    const tail = slug ? `${id}-${slug}` : id;
    return page({ ...site, url: `${origin}/juego/${tail}`, go: `${origin}/#juego/${tail}` });
  }
  if (!g) return page({ ...site, status: 404, url: `${origin}/`, go: `${origin}/#juegos` });

  const art = g.artwork_ids?.[0] ?? g.screenshot_ids?.[0];
  return page({
    title: `${g.title} · CLICK!`,
    description: describe(g),
    url: origin + gamePath(g),
    image: art ? IMG('1080p', art) : g.cover_id ? IMG('cover_big_2x', g.cover_id) : site.image,
    wide: Boolean(art) || !g.cover_id,
    go: `${origin}/${gameHash(g)}`,
  });
}

export default { fetch: request => handle(request) };
