// Enlaces de cada juego. En la barra de direcciones va un hash (#juego/…), que funciona
// sin servidor; para compartir se usa /juego/…, que Vercel sirve con la vista previa
// del juego (api/juego.mjs) y luego abre el hash.
export const slugify = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
const tail = g => `${g.id}-${slugify(g.title)}`;
export const gameHash = g => `#juego/${tail(g)}`;
export const gamePath = g => `/juego/${tail(g)}`;
