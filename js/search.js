export function normalize(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

const SORTS = {
  score: (a, b) => b.score - a.score,
  year: (a, b) => b.year - a.year,
  title: (a, b) => a.title.localeCompare(b.title, 'es'),
  hours: (a, b) => a.hours - b.hours,
};

export function filterGames(games, { q = '', platform = '', genre = '', players = 0, sort = '' } = {}) {
  const terms = normalize(q).split(/\s+/).filter(Boolean);
  const out = games.filter(g => {
    if (platform && g.platform !== platform) return false;
    if (genre && !g.genres.includes(genre)) return false;
    if (players && g.players < players) return false;
    if (terms.length) {
      const hay = normalize(`${g.title} ${g.dev} ${g.genres.join(' ')}`);
      if (!terms.every(t => hay.includes(t))) return false;
    }
    return true;
  });
  return SORTS[sort] ? out.sort(SORTS[sort]) : out;
}

export function allGenres(games) {
  return [...new Set(games.flatMap(g => g.genres))].sort((a, b) => a.localeCompare(b, 'es'));
}
