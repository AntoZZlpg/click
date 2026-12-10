// Convierte un juego de IGDB en filas de nuestra base de datos.
// Sin dependencias: lo usan la función de Supabase (Deno) y los tests (Node).

// Tipos de IGDB que no son un juego en sí: DLC, expansión, pack, mod, episodio,
// temporada, fork, lote y actualización. Remakes, remasters y ports sí entran.
const NOT_A_GAME = new Set([1, 2, 3, 5, 6, 7, 12, 13, 14]);

const GENRES_ES = {
  'point-and-click': 'Point and click', fighting: 'Lucha', shooter: 'Disparos', music: 'Música',
  platform: 'Plataformas', puzzle: 'Puzles', racing: 'Carreras', 'real-time-strategy-rts': 'Estrategia en tiempo real',
  'role-playing-rpg': 'Rol', simulator: 'Simulación', sport: 'Deportes', strategy: 'Estrategia',
  'turn-based-strategy-tbs': 'Estrategia por turnos', tactical: 'Táctica', 'hack-and-slash-beat-em-up': 'Hack and slash',
  'quiz-trivia': 'Preguntas', pinball: 'Pinball', adventure: 'Aventura', indie: 'Indie', arcade: 'Arcade',
  'visual-novel': 'Novela visual', 'card-and-board-game': 'Cartas y tablero', moba: 'MOBA',
};

const MODES = {
  'single-player': 'single', multiplayer: 'multi', 'co-operative': 'coop', 'split-screen': 'local',
  'massively-multiplayer-online-mmo': 'online', 'battle-royale': 'online',
};

// Regiones de IGDB por orden de preferencia: Europa, mundial; luego la más temprana
const REGION_RANK = { 1: 0, 8: 1 };

const id = x => (x && typeof x === 'object' ? x.id : x);
const isoDay = s => new Date(s * 1000).toISOString().slice(0, 10);
const round = n => (typeof n === 'number' ? Math.round(n) : null);

export function precision(format) {
  if (format === 1) return 'month';
  if (format === 2) return 'year';
  if (format >= 3 && format <= 6) return 'quarter';
  if (format === 7) return 'tbd';
  return 'day';
}

function bestDate(dates) {
  const rank = d => REGION_RANK[d.release_region ?? d.region] ?? 2;
  return [...dates].sort((a, b) => rank(a) - rank(b) || (a.date ?? Infinity) - (b.date ?? Infinity))[0];
}

export function transformGame(g, platformIds) {
  const type = g.game_type ?? g.category ?? 0;
  if (NOT_A_GAME.has(id(type))) return null;
  const ours = (g.platforms ?? []).map(id).filter(p => platformIds.includes(p));
  if (!ours.length) return null;

  const platforms = ours.map(p => {
    const dates = (g.release_dates ?? []).filter(d => id(d.platform) === p);
    if (!dates.length) return { game_id: g.id, platform_id: p, release_date: null, date_precision: 'tbd' };
    const d = bestDate(dates);
    const prec = precision(d.date_format ?? d.category);
    return {
      game_id: g.id, platform_id: p,
      release_date: prec === 'tbd' || d.date == null ? null : isoDay(d.date),
      date_precision: d.date == null ? 'tbd' : prec,
    };
  });
  const known = platforms.map(p => p.release_date).filter(Boolean).sort();

  const modes = [...new Set((g.game_modes ?? []).map(m => MODES[m.slug]).filter(Boolean))];
  const counts = (g.multiplayer_modes ?? [])
    .filter(m => ours.includes(id(m.platform)))
    .flatMap(m => [m.offlinemax, m.onlinemax, m.offlinecoopmax, m.onlinecoopmax])
    .filter(n => typeof n === 'number' && n > 0 && n <= 1000); // 99999 = «sin límite»: no es un dato
  const players = counts.length ? Math.max(...counts)
    : modes.length === 1 && modes[0] === 'single' ? 1 : null;

  const genres = [], seenGenre = new Set();
  for (const x of g.genres ?? []) {
    if (!x?.id || seenGenre.has(x.id)) continue;
    seenGenre.add(x.id);
    genres.push({ id: x.id, slug: x.slug, name_en: x.name, name_es: GENRES_ES[x.slug] ?? null });
  }

  const companies = [], gameCompanies = [], seenCo = new Set(), seenRole = new Set();
  for (const ic of g.involved_companies ?? []) {
    const c = ic.company;
    if (!c?.id) continue;
    if (!seenCo.has(c.id)) { seenCo.add(c.id); companies.push({ id: c.id, name: c.name }); }
    for (const role of ['developer', 'publisher']) {
      const key = `${c.id}:${role}`;
      if (ic[role] && !seenRole.has(key)) { seenRole.add(key); gameCompanies.push({ game_id: g.id, company_id: c.id, role }); }
    }
  }

  return {
    game: {
      id: g.id, slug: g.slug, title: g.name, summary_en: g.summary ?? null,
      first_release: known[0] ?? null, game_type: id(type),
      cover_id: g.cover?.image_id ?? null,
      artwork_ids: (g.artworks ?? []).map(a => a.image_id).filter(Boolean),
      screenshot_ids: (g.screenshots ?? []).map(a => a.image_id).filter(Boolean),
      critic_score: round(g.aggregated_rating), critic_count: g.aggregated_rating_count ?? null,
      user_score: round(g.rating), user_count: g.rating_count ?? null,
      players_max: players, modes,
      igdb_url: g.url ?? null,
      igdb_updated_at: g.updated_at ? new Date(g.updated_at * 1000).toISOString() : null,
      parent_id: id(g.version_parent) ?? null, // edición especial de otro juego
    },
    platforms, genres, gameGenres: genres.map(x => ({ game_id: g.id, genre_id: x.id })),
    companies, gameCompanies,
  };
}

// Más de 5000 horas no es una partida real: es un dato erróneo
const hours = s => (typeof s === 'number' && s > 0 && s <= 5000 * 3600 ? Math.max(1, Math.round(s / 3600)) : null);
export const toHours = t => ({ id: t.game_id, hours_main: hours(t.normally), hours_complete: hours(t.completely) });

export function coverURL(imageId, size = 'cover_big_2x') {
  return imageId ? `https://images.igdb.com/igdb/image/upload/t_${size}/${imageId}.webp` : null;
}

export const FIELDS = [
  'name', 'slug', 'summary', 'game_type', 'version_parent', 'first_release_date', 'updated_at', 'url',
  'cover.image_id', 'artworks.image_id', 'screenshots.image_id',
  'aggregated_rating', 'aggregated_rating_count', 'rating', 'rating_count',
  'genres.slug', 'genres.name', 'game_modes.slug',
  'involved_companies.company.name', 'involved_companies.developer', 'involved_companies.publisher',
  'platforms', 'release_dates.platform', 'release_dates.date', 'release_dates.date_format', 'release_dates.release_region',
  'multiplayer_modes.platform', 'multiplayer_modes.offlinemax', 'multiplayer_modes.onlinemax',
  'multiplayer_modes.offlinecoopmax', 'multiplayer_modes.onlinecoopmax',
];

export function gamesQuery({ platforms, after = 0, limit = 500, since }) {
  const where = [`platforms = (${platforms.join(',')})`, `id > ${after}`];
  if (since) where.push(`updated_at > ${since}`);
  return `fields ${FIELDS.join(',')}; where ${where.join(' & ')}; sort id asc; limit ${limit};`;
}
