// Sirve el proyecto a Playwright interceptando peticiones (sin abrir puertos).
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export const ORIGIN = 'http://click.test';
export async function serve(context, { supabase } = {}) {
  await context.route(`${ORIGIN}/**`, async route => {
    let path = new URL(route.request().url()).pathname;
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(ROOT, decodeURIComponent(path)));
      await route.fulfill({ status: 200, body, contentType: TYPES[extname(path)] || 'application/octet-stream' });
    } catch { await route.fulfill({ status: 404, body: 'not found' }); }
  });
  // Fuentes externas: sin red en pruebas, se usan las de reserva.
  await context.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, body: '', contentType: 'text/css' }));
  // Catálogo: sin red se corta (la web usa sus 70 juegos); una prueba puede dar su propio servidor falso.
  await context.route(/\.supabase\.co\//, r => (supabase ? supabase(r) : r.abort()));
  await context.route(/images\.igdb\.com/, r => r.fulfill({ status: 404, body: '' }));
}
