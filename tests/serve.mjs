// Sirve el proyecto a Playwright interceptando peticiones (sin abrir puertos).
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export const ORIGIN = 'http://click.test';
const CSP = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')).headers
  .flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy').value;
// Turnstile falso: cada token es tok-1, tok-2… (uno nuevo al renderizar y en cada reset)
const FAKE_TURNSTILE = `(() => { let n = 0, opts = null;
  const give = () => setTimeout(() => opts && opts.callback('tok-' + (++n)), 20);
  window.turnstile = { render(el, o) { opts = o; window.__tsOpts = o; give(); return 'w1'; }, reset() { give(); }, remove() {} };
})();`;
// Antibots que rechaza esta dirección, como hace Cloudflare con un dominio que no está en la lista (110200)
const DOMAIN_TURNSTILE = `(() => { let opts = null;
  window.turnstile = { render(el, o) { opts = o; setTimeout(() => o['error-callback']('110200'), 20); return 'w1'; }, reset() { setTimeout(() => opts['error-callback']('110200'), 20); }, remove() {} };
})();`;
export async function serve(context, { supabase, turnstile = 'ok' } = {}) {
  await context.route(`${ORIGIN}/**`, async route => {
    let path = new URL(route.request().url()).pathname;
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(join(ROOT, decodeURIComponent(path)));
      // Las páginas llevan la misma política de seguridad (CSP) que en Vercel: lo que bloquee sale como error en la consola
      const headers = extname(path) === '.html' ? { 'content-security-policy': CSP } : {};
      await route.fulfill({ status: 200, body, headers, contentType: TYPES[extname(path)] || 'application/octet-stream' });
    } catch { await route.fulfill({ status: 404, body: 'not found' }); }
  });
  // Fuentes externas: sin red en pruebas, se usan las de reserva.
  await context.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, body: '', contentType: 'text/css' }));
  // Catálogo: sin red se corta (la web usa sus 70 juegos); una prueba puede dar su propio servidor falso.
  await context.route(/\.supabase\.co\//, r => (supabase ? supabase(r) : r.abort()));
  // Antibots: por defecto el falso ('ok'); una prueba puede pedir que falle al cargar ('fail')
  await context.route(/challenges\.cloudflare\.com\//, r => (turnstile === 'fail' ? r.abort() : r.fulfill({ status: 200, contentType: 'text/javascript', body: turnstile === 'domain' ? DOMAIN_TURNSTILE : FAKE_TURNSTILE })));
  await context.route(/images\.igdb\.com/, r => r.fulfill({ status: 404, body: '' }));
}
