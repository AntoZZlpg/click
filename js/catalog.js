// El catálogo de juegos: lo pide a Supabase (todo Switch y Switch 2, importado de IGDB)
// y, si no hay conexión, usa los 70 juegos que vienen con la web.
import { LEGACY } from './legacy.js';
import { GAMES } from './data.js';
import { filterGames, allGenres } from './search.js';

const COLS = 'id,slug,title,first_release,year,cover_id,critic_score,user_score,players_max,hours_main,modes,platforms,genres,developer,popularity';
const PLATFORM = { switch: 'Switch', 'switch-2': 'Switch 2' };
const SLUG = { Switch: 'switch', 'Switch 2': 'switch-2' };
const ORDER = {
  popular: 'popularity.desc,id.asc',
  score: 'critic_score.desc.nullslast,popularity.desc',
  year: 'first_release.desc.nullslast,popularity.desc',
  title: 'title.asc',
  hours: 'hours_main.asc.nullslast,popularity.desc',
};

// Colores y motivo de la portada diseñada (cuando un juego no tiene carátula)
const LOOKS = [
  ['#D7263D', '#F5E663', 'circle'], ['#3A5A8C', '#F2C14E', 'triangle'], ['#2F6F5E', '#E8D27A', 'wave'],
  ['#1D1D1F', '#FF4554', 'star'], ['#7CC6A4', '#FFF4C2', 'dots'], ['#5B3A8E', '#FF8FAB', 'grid'],
  ['#E76F51', '#2A9D8F', 'stripes'], ['#0B3954', '#BFD7EA', 'wave'], ['#F77F00', '#003049', 'grid'],
  ['#6B2737', '#E0B65B', 'triangle'], ['#14213D', '#FCA311', 'star'], ['#4E8C3A', '#F6D365', 'dots'],
];
const lookOf = id => {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [color, accent, motif] = LOOKS[h % LOOKS.length];
  return { color, accent, motif };
};

/** Una fila del catálogo convertida en el juego que pintan las pantallas. */
export function fromRow(r) {
  const platforms = (r.platforms ?? []).map(p => PLATFORM[p]).filter(Boolean);
  return {
    id: String(r.id), slug: r.slug, title: r.title,
    platforms, platform: platforms.includes('Switch') ? 'Switch' : platforms[0] ?? 'Switch',
    year: r.year ?? null, date: r.first_release ?? null, dev: r.developer ?? null,
    genres: r.genres ?? [], players: r.players_max ?? null, hours: r.hours_main ?? null,
    score: r.critic_score ?? null, cover: r.cover_id ?? null, blurb: null, art: null,
    ...lookOf(r.id),
  };
}

const IMG = (size, id) => `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.webp`;
/** Carátula de IGDB al tamaño justo, con la versión doble para pantallas retina. */
export function coverSrc(id, size = 'sm') {
  if (size === 'xs') return { src: IMG('cover_small_2x', id), srcset: '' };
  const [one, two] = size === 'md' ? ['cover_big_2x', '720p'] : ['cover_big', 'cover_big_2x'];
  return { src: IMG(one, id), srcset: `${IMG(one, id)} 1x, ${IMG(two, id)} 2x` };
}
export const artSrc = id => IMG('1080p', id);

const localGame = g => ({ ...g, id: LEGACY[g.id] ?? g.id, slug: g.id, platforms: [g.platform], cover: null, art: null, date: null });
const LOCAL = GAMES.map(localGame);

export function createCatalog({ url, key, fetch = globalThis.fetch?.bind(globalThis), onMode = () => {}, today = () => new Date().toISOString().slice(0, 10), random = Math.random } = {}) {
  const cache = new Map();
  const remember = list => { for (const g of list) cache.set(g.id, { ...cache.get(g.id), ...g }); return list; };
  const cat = { mode: url && key ? 'remote' : 'local' };

  function goLocal(err) {
    if (cat.mode === 'local') return;
    cat.mode = 'local';
    if (err) console.warn('Catálogo sin conexión, uso los juegos de la web:', err);
    onMode('local');
  }

  async function rest(path, { count = false } = {}) {
    const headers = { apikey: key, Accept: 'application/json' };
    if (count) headers.Prefer = 'count=exact';
    const res = await fetch(`${url}/rest/v1/${path}`, { headers });
    if (!res.ok) throw new Error(`Supabase respondió ${res.status}`);
    const body = await res.json();
    const total = Number(res.headers.get('content-range')?.split('/')[1]);
    return { body, total: Number.isFinite(total) ? total : body.length };
  }

  // Intenta en Supabase; si falla, usa los juegos de la web (y ya no vuelve a intentarlo)
  async function either(remote, local) {
    if (cat.mode === 'remote') {
      try { return await remote(); } catch (err) { goLocal(err); }
    }
    return local();
  }

  const enc = encodeURIComponent;
  function filters({ platform = '', genre = '', players = 0 }) {
    const out = [];
    if (SLUG[platform]) out.push(`platforms=cs.${enc(`{${SLUG[platform]}}`)}`);
    if (genre) out.push(`genres=cs.${enc(`{"${genre.replace(/"/g, '\\"')}"}`)}`);
    if (players) out.push(`players_max=gte.${Number(players)}`);
    return out;
  }

  function localPage({ q = '', platform = '', genre = '', players = 0, sort = 'popular', offset = 0, limit = 48 }) {
    const all = filterGames(LOCAL, { q, platform, genre, players, sort: sort === 'popular' ? 'score' : sort });
    return { games: remember(all.slice(offset, offset + limit)), total: all.length };
  }

  cat.page = (opts = {}) => either(async () => {
    const { q = '', sort = 'popular', offset = 0, limit = 48 } = opts;
    const parts = [`select=${COLS}`, ...filters(opts)];
    let path;
    if (q.trim()) {
      path = `rpc/search_games?q=${enc(q.trim())}&lim=100&${parts.join('&')}`;
    } else {
      if (sort === 'year') parts.push(`first_release=lte.${today()}`);
      parts.push(`order=${ORDER[sort] ?? ORDER.popular}`);
      path = `catalog?${parts.join('&')}`;
    }
    const { body, total } = await rest(`${path}&offset=${offset}&limit=${limit}`, { count: true });
    return { games: remember(body.map(fromRow)), total };
  }, () => localPage(opts));

  cat.get = id => either(async () => {
    if (!/^\d+$/.test(String(id))) return null;
    const [card, more] = await Promise.all([
      rest(`catalog?select=${COLS}&id=eq.${id}`),
      rest(`games?select=summary_en,blurb_es,artwork_ids,screenshot_ids,hours_complete&id=eq.${id}`),
    ]);
    if (!card.body[0]) return null;
    const m = more.body[0] ?? {};
    const g = { ...fromRow(card.body[0]), blurb: m.blurb_es || m.summary_en || null, art: m.artwork_ids?.[0] ?? m.screenshot_ids?.[0] ?? null, hoursAll: m.hours_complete ?? null };
    return remember([g])[0];
  }, () => LOCAL.find(g => g.id === String(id)) ?? null);

  cat.many = ids => {
    const want = [...new Set(ids.map(String))];
    if (!want.length) return Promise.resolve([]);
    return either(async () => {
      const nums = want.filter(id => /^\d+$/.test(id));
      if (!nums.length) return [];
      const { body } = await rest(`catalog?select=${COLS}&id=in.(${nums.join(',')})`);
      const got = new Map(remember(body.map(fromRow)).map(g => [g.id, g]));
      return want.map(id => got.get(id)).filter(Boolean);
    }, () => want.map(id => LOCAL.find(g => g.id === id)).filter(Boolean));
  };

  cat.similar = (game, n = 4) => either(async () => {
    const by = game.genres?.[0] ? filters({ genre: game.genres[0] }) : [];
    const { body } = await rest(`catalog?select=${COLS}&${[...by, `id=neq.${game.id}`].join('&')}&order=${ORDER.popular}&limit=${n}`);
    return remember(body.map(fromRow));
  }, () => LOCAL.filter(o => o.id !== game.id && o.genres.includes(game.genres[0])).sort((a, b) => b.score - a.score).slice(0, n));

  cat.random = async (opts = {}) => {
    const { total } = await cat.page({ ...opts, offset: 0, limit: 1 });
    if (!total) return null;
    const { games } = await cat.page({ ...opts, offset: Math.floor(random() * total), limit: 1 });
    return games[0] ?? null;
  };

  cat.genres = () => either(async () => {
    const { body } = await rest('genres?select=name_es,name_en');
    return [...new Set(body.map(g => g.name_es || g.name_en))].sort((a, b) => a.localeCompare(b, 'es'));
  }, () => allGenres(LOCAL));

  // Para el inicio: lo más popular de los últimos tres años (sin juegos aún por salir)
  cat.featured = (n = 12) => either(async () => {
    const to = today();
    const from = `${Number(to.slice(0, 4)) - 3}${to.slice(4)}`;
    const { body } = await rest(`catalog?select=${COLS}&first_release=gte.${from}&first_release=lte.${to}&order=${ORDER.popular}&limit=${n}`);
    return remember(body.map(fromRow));
  }, () => [...LOCAL].sort((a, b) => b.score - a.score).slice(0, n));

  cat.peek = id => cache.get(String(id));
  return cat;
}
