// Genera assets/social.png (1200×630) y los iconos a partir de tools/social.html.
//   node tools/make-images.mjs
import { createRequire } from 'node:module';
import { serve, ORIGIN } from '../tests/serve.mjs';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');

const out = f => fileURLToPath(new URL(`../assets/${f}`, import.meta.url));
const browser = await chromium.launch();
async function shot(mode, size, file, scale = 1) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale });
  await serve(ctx);
  const page = await ctx.newPage();
  await page.goto(`${ORIGIN}/tools/social.html${mode ? `?mode=${mode}` : ''}`);
  await page.waitForSelector('html[data-done]');
  await page.screenshot({ path: out(file), omitBackground: mode === 'icon' });
  await ctx.close();
}
await shot('', [1200, 630], 'social.png');
await shot('icon', [512, 512], 'icon-512.png');
await shot('icon', [512, 512], 'icon-192.png', 192 / 512);
await shot('icon-full', [512, 512], 'apple-touch-icon.png', 180 / 512);
await browser.close();
