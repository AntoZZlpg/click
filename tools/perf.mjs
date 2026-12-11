// Mide la fluidez de la web en local con datos reales (Supabase y portadas de IGDB).
// Sirve los archivos de este proyecto en http://click.test, ralentiza la CPU y cuenta
// fotogramas, pintados y recálculos de diseño en varias escenas.
//   node tools/perf.mjs [cpu=4] [etiqueta]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { readFile, writeFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://click.test';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const CPU = Number(process.argv[2] || 4);
const LABEL = process.argv[3] || 'medida';
// Solo para experimentos: CSS extra que se añade a la página (p. ej. para apagar una capa).
const EXTRA_CSS = process.env.PERF_CSS || '';

const browser = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, hasTouch: false });
await context.route(`${ORIGIN}/**`, async route => {
  let path = new URL(route.request().url()).pathname;
  if (path.endsWith('/')) path += 'index.html';
  try { route.fulfill({ status: 200, body: await readFile(join(ROOT, decodeURIComponent(path))), contentType: TYPES[extname(path)] || 'application/octet-stream' }); }
  catch { route.fulfill({ status: 404, body: '' }); }
});
await context.route(/challenges\.cloudflare\.com/, r => r.abort());
await context.addInitScript(() => localStorage.setItem('click.booted', 'true'));
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send('Performance.enable');

if (EXTRA_CSS) await context.addInitScript(css => addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = css; document.head.append(st); }), EXTRA_CSS);
await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
await page.waitForTimeout(4000); // portadas y animaciones de entrada
await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });

async function metrics() {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map(m => [m.name, m.value]));
}
// Cuenta fotogramas dentro de la página mientras `act` se ejecuta.
async function scene(name, ms, act = async () => {}) {
  await page.evaluate(() => {
    // Un solo contador a la vez: cada escena tiene su número y el de la anterior se para solo.
    const gen = (window.__gen = (window.__gen || 0) + 1);
    window.__f = []; let last = performance.now();
    const tick = t => { if (window.__gen !== gen || !window.__run) return; window.__f.push(t - last); last = t; requestAnimationFrame(tick); };
    window.__run = true; requestAnimationFrame(tick);
  });
  const a = await metrics();
  const t0 = Date.now();
  await act();
  const left = ms - (Date.now() - t0);
  if (left > 0) await page.waitForTimeout(left);
  const b = await metrics();
  const frames = await page.evaluate(() => { window.__run = false; return window.__f.slice(1); });
  const secs = (b.Timestamp - a.Timestamp);
  const sorted = [...frames].sort((x, y) => x - y);
  const p = q => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return {
    escena: name,
    fps: +(frames.length / secs).toFixed(1),
    'p95 ms': +p(0.95).toFixed(1),
    'saltos >50ms': frames.filter(f => f > 50).length,
    'layout/s': +((b.LayoutCount - a.LayoutCount) / secs).toFixed(1),
    'estilo/s': +((b.RecalcStyleCount - a.RecalcStyleCount) / secs).toFixed(1),
    'script ms/s': +(((b.ScriptDuration - a.ScriptDuration) * 1000) / secs).toFixed(0),
    'layout ms/s': +(((b.LayoutDuration - a.LayoutDuration) * 1000) / secs).toFixed(0),
    'estilo ms/s': +(((b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000) / secs).toFixed(0),
    'tareas ms/s': +(((b.TaskDuration - a.TaskDuration) * 1000) / secs).toFixed(0),
  };
}

const out = [];
out.push(await scene('portada quieta', 5000));
out.push(await scene('portada con ratón', 5000, async () => {
  for (let i = 0; i < 60; i++) { await page.mouse.move(300 + (i % 20) * 50, 300 + (i % 7) * 40); await page.waitForTimeout(60); }
}));
out.push(await scene('portada flechas', 5000, async () => {
  for (let i = 0; i < 12; i++) { await page.keyboard.press(i < 6 ? 'ArrowRight' : 'ArrowLeft'); await page.waitForTimeout(300); }
}));
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
await page.goto(`${ORIGIN}/#juegos`);
await page.waitForTimeout(5000);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
out.push(await scene('juegos quieto', 4000));
out.push(await scene('juegos scroll', 6000, async () => {
  await page.mouse.move(800, 500);
  for (let i = 0; i < 30; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(100); }
  for (let i = 0; i < 30; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(100); }
}));
out.push(await scene('juegos ratón por casillas', 5000, async () => {
  for (let i = 0; i < 60; i++) { await page.mouse.move(250 + (i % 12) * 100, 300 + (i % 5) * 80); await page.waitForTimeout(60); }
}));

console.table(out);
await writeFile(join(ROOT, `.superpowers/perf-${LABEL}.json`), JSON.stringify(out, null, 2));
await browser.close();
