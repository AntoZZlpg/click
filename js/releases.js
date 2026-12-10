// Próximos lanzamientos para Switch 2. Revisado el 10 de diciembre de 2026.
// Solo entran fechas que aparecen tal cual en la lista de Wikipedia o que confirman
// al menos dos fuentes. Fechas de Europa cuando la fuente las separa.
// `date`: día exacto (AAAA-MM-DD) o solo mes (AAAA-MM). `window`: sin fecha todavía.
// Hay que repasar esta lista cada pocas semanas: las fechas cambian.

export const UPDATED = '2026-12-10';

export const SOURCES = [
  { name: 'Wikipedia: List of Nintendo Switch 2 games', url: 'https://en.wikipedia.org/wiki/List_of_Nintendo_Switch_2_games' },
  { name: 'Nintendo Insider: Nintendo Switch 2 in 2027', url: 'https://www.nintendo-insider.com/nintendo-switch-2-in-2027-every-game-and-their-release-dates/' },
  { name: 'Nintendo Life: Yooka-Laylee Definitive Edition', url: 'https://nintendolife.com/news/2026/11/yooka-laylee-and-the-impossible-lair-is-getting-a-definitive-edition-on-switch-2' },
  { name: 'Nintendo Wire: Kirby and the World Beyond', url: 'https://nintendowire.com/news/2026/12/01/kirby-and-the-world-beyond-coming-march-2027-as-game-key-card-release-price-and-amiibo-support-confirmed/' },
];

const R = (id, title, when, by, look, extra = {}) => {
  const [color, accent, motif] = look;
  const base = /^\d{4}-\d{2}/.test(when) ? { date: when } : { window: when[0], sort: when[1] };
  return Object.freeze({ id, title, ...base, by, color, accent, motif, platform: 'Switch 2', ...extra });
};

export const RELEASES = [
  R('yooka-il', 'Yooka-Laylee and the Impossible Lair: Definitive Edition', '2026-12-15', 'Playtonic Games', ['#2F9E44', '#FFD23F', 'circle'], { note: 'Mejora gratis si ya lo tienes en Switch' }),
  R('armatus', 'Armatus', '2027-01-07', 'Counterplay Games · Fictions', ['#2B2D42', '#EF476F', 'triangle']),
  R('danganronpa-2x2', 'Danganronpa 2x2', '2027-01-14', 'Spike Chunsoft', ['#E63946', '#111111', 'stripes']),
  R('panzer-zwei', 'Panzer Dragoon II Zwei: Remake', '2027-01-21', 'MegaPixel Studio · Forever Entertainment', ['#3A6EA5', '#F4D35E', 'wave']),
  R('arizona-sunshine', 'Arizona Sunshine', '2027-01-21', 'Vertigo Games', ['#E76F51', '#264653', 'circle']),
  R('metroid-ravenous', 'Metroid Ravenous', '2027-01-28', 'MercurySteam · Nintendo', ['#1B263B', '#FF7B00', 'grid'], { hot: true }),
  R('muramasa-rb', 'Muramasa: Revenant Blades', '2027-02-04', 'Vanillaware · Xseed Games', ['#7B2CBF', '#FFB4A2', 'wave']),
  R('tomb-raider-loa', 'Tomb Raider: Legacy of Atlantis', '2027-02-12', 'Crystal Dynamics · Amazon Game Studios', ['#0B6E4F', '#C9A227', 'triangle'], { hot: true }),
  R('yugioh-tfgx', 'Yu-Gi-Oh! Tag Force GX', '2027-02-16', 'Matrix Software · Konami', ['#C1121F', '#FDF0D5', 'star']),
  R('among-us-story', 'Among Us Story: On Guard', '2027-02-17', 'Innersloth', ['#D62828', '#8ECAE6', 'dots']),
  R('hyrule-warriors-de', 'Hyrule Warriors: Age of Calamity – Definitive Edition', '2027-02-25', 'Omega Force · Koei Tecmo, Nintendo', ['#1D3557', '#A8DADC', 'triangle'], { hot: true }),
  R('kirby-world-beyond', 'Kirby and the World Beyond', '2027-03-04', 'HAL Laboratory · Nintendo', ['#FF8FB1', '#FFE66D', 'star'], { hot: true }),
  R('petal-runner', 'Petal Runner', '2027-03-08', 'Nano Park Studios · Iam8bit', ['#F4A261', '#E76F51', 'circle']),
  R('arms-longer', 'My Arms Are Longer Now', '2027-03-11', 'Toot Games · Jackbox Games', ['#8338EC', '#FFBE0B', 'dots']),
  R('007-first-light', '007 First Light – Deluxe Edition', '2027-03-18', 'IO Interactive', ['#111111', '#D4AF37', 'circle'], { hot: true }),
  R('ff7-revelation', 'Final Fantasy VII Revelation', '2027-04-08', 'Square Enix', ['#0D1B2A', '#4CC9F0', 'wave'], { hot: true }),
  R('lords-fallen-2', 'Lords of the Fallen II', '2027-04', 'Hexworks · CI Games', ['#3D405B', '#E07A5F', 'stripes']),
  R('persona-4-revival', 'Persona 4 Revival', '2027-05-20', 'Atlus · Sega', ['#FFD000', '#111111', 'stripes'], { hot: true }),
  R('mega-man-do', 'Mega Man: Dual Override', ['Primer semestre de 2027', '2027-06-30'], 'Capcom', ['#0077B6', '#90E0EF', 'grid']),
  R('ninjala-2', 'Ninjala 2: The Uncharted World', ['Primer semestre de 2027', '2027-06-30'], 'GungHo Online Entertainment', ['#06D6A0', '#FF006E', 'dots']),
  R('pokemon-winds-waves', 'Pokémon Winds and Waves', ['2027', '2027-12-31'], 'Game Freak · Nintendo, The Pokémon Company', ['#118AB2', '#FFD166', 'wave'], { hot: true }),
  R('kingdom-hearts-4', 'Kingdom Hearts IV', ['2027', '2027-12-31'], 'Square Enix', ['#14213D', '#FCA311', 'star'], { hot: true }),
  R('xenoblade-genesis', 'Xenoblade Genesis', ['2027', '2027-12-31'], 'Estudio por confirmar', ['#2A9D8F', '#E9F5DB', 'grid'], { hot: true }),
  R('pikuniku-2', 'Pikuniku 2', ['2027', '2027-12-31'], 'Sectordub · Devolver Digital', ['#FF5D8F', '#FFF1A8', 'circle']),
  R('cairn', 'Cairn', ['2027', '2027-12-31'], 'The Game Bakers', ['#6B705C', '#FFE8D6', 'triangle']),
];
