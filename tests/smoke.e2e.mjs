import { test, before, after } from 'node:test';
import { PIECES } from '../js/avatar.js';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { serve, ORIGIN } from './serve.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open({ booted = true, storage = {}, view = 'catalog', ...ctxOpts } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...ctxOpts });
  await serve(ctx);
  await ctx.addInitScript(([b, s]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (b) localStorage.setItem('click.booted', 'true');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, [booted, storage]);
  const page = await ctx.newPage();
  const errors = [];
  // Sin red, la conexión cortada con el catálogo es lo esperado: la web pasa a sus 70 juegos
  page.on('console', m => { if (m.type() === 'error' && !/supabase\.co/.test(m.location().url)) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(ORIGIN + (view === 'catalog' ? '/#juegos' : '/'));
  await page.waitForSelector('#boot', { state: 'hidden', timeout: 5000 });
  return { page, errors, ctx };
}

test('first visit: boot waits for a gesture and can be skipped', async () => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(c);
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(ORIGIN + '/');
  await p.waitForTimeout(400);
  assert.equal(await p.isVisible('#bootPrompt'), true);
  await p.click('#bootSkip');
  await p.waitForSelector('#boot', { state: 'hidden', timeout: 2000 });
  assert.equal(await p.evaluate(() => localStorage.getItem('click.booted')), 'true');
  assert.deepEqual(errs, []);
  await c.close();
});

test('search, empty state and clearing filters', async () => {
  const { page, errors, ctx } = await open();
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'q');
  await page.keyboard.type('zelda');
  const n = await page.locator('.tile').count();
  assert.ok(n >= 4, `zelda results: ${n}`);
  await page.fill('#q', 'pokemon');
  assert.ok(await page.locator('.tile').count() >= 3);
  await page.check('input[name="platform"][value="Switch 2"]', { force: true });
  await page.fill('#q', 'zelda');
  await page.check('input[name="players"][value="8"]', { force: true });
  assert.equal(await page.locator('.tile').count(), 0);
  assert.equal(await page.isVisible('#empty'), true);
  await page.click('#clearBtn');
  // Se cargan de 48 en 48: el botón trae el resto
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 48);
  assert.equal(await page.isVisible('#moreBtn'), true);
  await page.click('#moreBtn');
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 70);
  assert.equal(await page.isVisible('#moreBtn'), false);
  assert.equal(await page.isVisible('#empty'), false);
  assert.equal(await page.isVisible('#offlineNote'), true);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('detail: favorite persists after reload, Esc closes', async () => {
  const { page, errors, ctx } = await open();
  await page.click('.tile >> nth=0');
  await page.waitForSelector('#sheet[open]');
  await page.click('[data-act="fav"]');
  assert.equal(await page.getAttribute('[data-act="fav"]', 'aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet:not([open])', { state: 'attached' });
  await page.reload();
  await page.waitForSelector('#boot', { state: 'hidden' });
  assert.equal(await page.textContent('[data-count="fav"]'), '1');
  await page.click('[data-tab="fav"]');
  assert.equal(await page.locator('.tile').count(), 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('compare two games opens the head-to-head table', async () => {
  const { page, errors, ctx } = await open();
  for (const i of [0, 1, 2]) {
    await page.click(`.tile >> nth=${i}`);
    await page.waitForSelector('#sheet[open]');
    await page.click('[data-act="compare"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#sheet:not([open])', { state: 'attached' });
  }
  assert.equal(await page.locator('.tray__slot:not(.tray__slot--empty)').count(), 2);
  await page.click('#compareBtn');
  await page.waitForSelector('#compareDlg[open]');
  assert.equal(await page.locator('.vs thead th').count(), 3);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#compareDlg:not([open])', { state: 'attached' });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('random pick opens a detail sheet', async () => {
  const { page, errors, ctx } = await open({ reducedMotion: 'reduce' });
  await page.click('#randomBtn');
  await page.waitForSelector('#sheet[open]', { timeout: 4000 });
  assert.ok((await page.textContent('#sheetTitle')).length > 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('arrow keys move between tiles', async () => {
  const { page, ctx } = await open();
  await page.focus('#q');
  await page.keyboard.press('ArrowDown');
  const first = await page.evaluate(() => document.activeElement.dataset.id);
  await page.keyboard.press('ArrowRight');
  const second = await page.evaluate(() => document.activeElement.dataset.id);
  assert.ok(first && second && first !== second);
  await ctx.close();
});

test('corrupt storage still loads the app', async () => {
  const { page, errors, ctx } = await open({ storage: { 'click.fav': '{oops', 'click.compare': '"x"', 'click.theme': 'nope' } });
  assert.ok(await page.locator(".tile").count() >= 48);
  assert.equal(await page.isVisible('#tray'), false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('touch devices keep the native cursor and fit the screen', async () => {
  const { page, errors, ctx } = await open({ ...devices['iPhone 13'] });
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('has-hand')), false);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, `horizontal overflow ${overflow}px`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('blocked localStorage still shows the app (no stuck boot)', async () => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(c);
  await c.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }));
  const p = await c.newPage();
  await p.goto(ORIGIN + '/');
  await p.waitForTimeout(600);
  if (await p.isVisible('#bootSkip')) await p.click('#bootSkip');
  await p.waitForSelector('#boot', { state: 'hidden', timeout: 3000 });
  assert.ok(await p.locator('.tile').count() >= 48);
  await c.close();
});

test('hand cursor stays on top of open dialogs', async () => {
  const { page, ctx } = await open();
  await page.mouse.move(400, 400);
  await page.click('.tile >> nth=0');
  await page.waitForSelector('#sheet[open]');
  await page.mouse.move(1100, 500);
  await page.waitForTimeout(100);
  const ok = await page.evaluate(() => {
    const h = document.getElementById('hand');
    return h.classList.contains('is-visible') && h.matches(':popover-open');
  });
  assert.equal(ok, true);
  await ctx.close();
});

test('app behind the boot screen is inert', async () => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(c);
  const p = await c.newPage();
  await p.goto(ORIGIN + '/');
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => document.querySelector('.shell').inert), true);
  await p.click('#bootSkip');
  await p.waitForSelector('#boot', { state: 'hidden' });
  assert.equal(await p.evaluate(() => document.querySelector('.shell').inert), false);
  await c.close();
});

test('repeat-visit boot is short', async () => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(c);
  await c.addInitScript(() => {
    localStorage.setItem('click.booted', 'true');
    new MutationObserver(() => {
      if (document.getElementById('boot')?.hidden && !window.__hiddenAt) window.__hiddenAt = performance.now();
    }).observe(document, { attributes: true, subtree: true });
  });
  const p = await c.newPage();
  await p.goto(ORIGIN + '/');
  await p.waitForSelector('#boot', { state: 'hidden', timeout: 5000 });
  const ms = await p.evaluate(() => window.__hiddenAt - performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd);
  assert.ok(ms < 1000, `boot took ${ms}ms`);
  await c.close();
});

test('viewport meta does not ask for edge-to-edge without safe-area padding', async () => {
  const { page, ctx } = await open();
  assert.ok(!(await page.getAttribute('meta[name="viewport"]', 'content')).includes('viewport-fit'));
  await ctx.close();
});

test('real cover photos load', async () => {
  const { page, ctx } = await open();
  const img = page.locator('.tile >> nth=0').locator('img');
  await img.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('.tile img')?.naturalWidth > 0, null, { timeout: 4000 });
  await ctx.close();
});

test('motion button toggles and persists', async () => {
  const { page, ctx } = await open();
  const before = await page.evaluate(() => document.documentElement.dataset.motion);
  assert.equal(before, 'full');
  await page.click('#motionBtn');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), 'reduced');
  await page.reload();
  await page.waitForSelector('#boot', { state: 'hidden' });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), 'reduced');
  await ctx.close();
});

test('reduced-motion system: offers to turn animations on and replays the boot', async () => {
  const { page, errors, ctx } = await open({ reducedMotion: 'reduce' });
  await page.waitForSelector('#motionToast', { state: 'visible', timeout: 3000 });
  await page.click('#motionToastOn');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), 'full');
  await page.waitForSelector('#boot', { state: 'visible', timeout: 2000 });
  await page.waitForSelector('#boot', { state: 'hidden', timeout: 5000 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('page entrance animates tiles after the boot', async () => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(c);
  await c.addInitScript(() => localStorage.setItem('click.booted', 'true'));
  const p = await c.newPage();
  await p.goto(ORIGIN + '/');
  await p.waitForSelector('#boot', { state: 'hidden' });
  const n = await p.evaluate(() => document.getAnimations().filter(a => a.effect?.target?.closest?.('.tile, .htile, .app-btn, .bar, .rail')).length);
  assert.ok(n > 5, `entrance animations: ${n}`);
  await c.close();
});

test('tab ink slides to the selected tab', async () => {
  const { page, ctx } = await open();
  const x0 = await page.evaluate(() => getComputedStyle(document.querySelector('.tabs__ink')).transform);
  await page.click('[data-tab="done"]');
  await page.waitForTimeout(450);
  const x1 = await page.evaluate(() => getComputedStyle(document.querySelector('.tabs__ink')).transform);
  assert.notEqual(x0, x1);
  await ctx.close();
});

test('segmented thumb sits under the checked option', async () => {
  const { page, ctx } = await open();
  const check = () => page.evaluate(() => {
    const f = document.querySelector('#fPlatform');
    const t = f.querySelector('.seg__thumb').getBoundingClientRect();
    const s = f.querySelector('input:checked + span').getBoundingClientRect();
    return Math.abs(t.left - s.left) + Math.abs(t.top - s.top) + Math.abs(t.width - s.width);
  });
  await page.waitForTimeout(500);
  assert.ok(await check() < 2, 'thumb under "Todas"');
  const colors = await page.evaluate(() => {
    const f = document.querySelector('#fPlatform');
    return [getComputedStyle(f.querySelector('.seg__thumb')).backgroundColor,
            getComputedStyle(f.querySelector('input:checked + span')).color];
  });
  assert.notEqual(colors[0], colors[1], 'checked text readable on the thumb');
  await page.click('#fPlatform label:nth-of-type(3)');
  await page.waitForTimeout(500);
  assert.ok(await check() < 2, 'thumb under "Switch 2"');
  await ctx.close();
});

test('detail opens as a centered window, on desktop and on a phone', async () => {
  for (const opts of [{}, { ...devices['iPhone 13'] }]) {
    const { page, ctx, errors } = await open(opts);
    await page.click('.tile >> nth=3');
    await page.waitForSelector('#sheet[open]');
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const r = document.getElementById('sheet').getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, vw: innerWidth, vh: innerHeight, w: r.width, h: r.height };
    });
    assert.ok(Math.abs(m.cx - m.vw / 2) < 3, `centered horizontally ${JSON.stringify(m)}`);
    assert.ok(Math.abs(m.cy - m.vh / 2) < 3, `centered vertically ${JSON.stringify(m)}`);
    assert.ok(m.w < m.vw && m.h < m.vh, 'leaves a margin around it');
    // Los botones de acción siguen alcanzables con scroll.
    await page.locator('[data-act="fav"]').scrollIntoViewIfNeeded();
    await page.click('[data-act="fav"]');
    assert.equal(await page.getAttribute('[data-act="fav"]', 'aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('tiles below the first screen wait, then pop in when scrolled to', async () => {
  const { page, ctx } = await open({ storage: { 'click.motion': 'full' } });
  await page.waitForTimeout(400);
  const last = await page.locator('.tile').last().elementHandle();
  assert.equal(await last.evaluate(t => t.classList.contains('is-waiting')), true, 'far tile waits');
  await last.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1100);
  assert.equal(await last.evaluate(t => t.classList.contains('is-waiting')), false, 'revealed after scrolling');
  assert.equal(await last.evaluate(t => getComputedStyle(t).opacity), '1');
  // Al reducir animaciones nada se queda escondido.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#motionBtn');
  await page.waitForTimeout(100);
  const hidden = await page.$$eval('.tile', ts => ts.filter(t => getComputedStyle(t).opacity !== '1').length);
  assert.equal(hidden, 0);
  await ctx.close();
});

// ---------- Menú de inicio estilo consola ----------
const homeSel = () => document.querySelector('#homeRow .htile.is-sel')?.dataset.id;

test('home menu is the default view: row of games, shortcut buttons, catalog hidden', async () => {
  const { page, ctx, errors } = await open({ view: 'home' });
  assert.equal(await page.isVisible('#home'), true);
  assert.equal(await page.isVisible('#grid'), false);
  const n = await page.locator('#homeRow .htile').count();
  assert.equal(n, 13, '12 games + "Todos los juegos"');
  assert.equal(await page.locator('#homeRow .htile').last().getAttribute('data-id'), 'all');
  assert.equal(await page.locator('#homeApps .app-btn').count(), 7);
  const first = await page.evaluate(homeSel);
  assert.ok(first, 'first tile selected');
  assert.ok((await page.textContent('#homeTitle')).trim().length > 0, 'title of the selected game shown');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('home: arrows move the selection, Enter on "Todos los juegos" opens the catalog, Esc goes back', async () => {
  const { page, ctx } = await open({ view: 'home' });
  const t0 = await page.textContent('#homeTitle');
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await page.textContent('#homeTitle'), t0);
  await page.keyboard.press('End');
  assert.equal(await page.evaluate(homeSel), 'all');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#grid', { state: 'visible' });
  assert.equal(await page.isVisible('#home'), false);
  assert.match(page.url(), /#juegos$/);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#home', { state: 'visible' });
  // Abajo pasa a los botones redondos.
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains('app-btn')), true);
  await ctx.close();
});

test('home: an opened game jumps to the front of the row', async () => {
  const { page, ctx } = await open({ view: 'home' });
  const third = await page.locator('#homeRow .htile >> nth=3').getAttribute('data-id');
  await page.click('#homeRow .htile >> nth=3');
  await page.waitForSelector('#sheet[open]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet:not([open])', { state: 'attached' });
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#homeRow .htile >> nth=0').getAttribute('data-id'), third);
  assert.equal(await page.evaluate(homeSel), third);
  await ctx.close();
});

test('home: the Favoritos shortcut opens the catalog on that tab', async () => {
  const { page, ctx } = await open({ view: 'home' });
  await page.click('#homeApps [data-app="fav"]');
  await page.waitForSelector('#grid', { state: 'attached' });
  await page.waitForSelector('.main', { state: 'visible' });
  assert.equal(await page.getAttribute('[data-tab="fav"]', 'aria-selected'), 'true');
  await ctx.close();
});

test('home: the game name sits over the selected tile and stays on screen', async () => {
  const { page, ctx } = await open({ view: 'home', viewport: { width: 390, height: 800 } });
  await page.waitForTimeout(1200); // fin de la entrada
  const gap = () => page.evaluate(() => {
    const t = document.querySelector('#homeRow .htile.is-sel').getBoundingClientRect();
    const h = document.getElementById('homeTitle').getBoundingClientRect();
    return { dx: Math.abs(h.left - t.left), right: h.right };
  });
  const a = await gap();
  assert.ok(a.dx < 4, `title offset ${a.dx}px`);
  assert.ok(a.right <= 390, `title overflows to ${a.right}`);
  await ctx.close();
});

test('games are shown as boxed game cases in the catalog, the home row and the detail', async () => {
  const { page, ctx } = await open({ view: 'home' });
  assert.equal(await page.locator('#homeRow .htile .gcase').count(), 12);
  await page.goto(ORIGIN + '/#juegos');
  await page.waitForSelector('.tile');
  assert.equal(await page.locator('.tile .gcase').count(), await page.locator('.tile').count());
  const r = await page.locator('.tile .gcase >> nth=0').boundingBox();
  assert.ok(r.height / r.width > 1.5, `case ratio ${r.height / r.width}`);
  await page.click('.tile >> nth=0');
  await page.waitForSelector('#sheet[open] .ocase__tray .gcard');
  await ctx.close();
});

test('icons float behind the page on home and catalog, without blocking clicks', async () => {
  const { page, ctx, errors } = await open({ view: 'home' });
  const n = await page.locator('.sky .sky__it').count();
  assert.ok(n >= 8, `icons ${n}`);
  assert.equal(await page.getAttribute('.sky', 'aria-hidden'), 'true');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.sky')).pointerEvents), 'none');
  await page.goto(ORIGIN + '/#juegos');
  await page.waitForSelector('.tile');
  assert.ok(await page.locator('.sky .sky__it').count() >= 8);
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Un icono del fondo que se ve y no tiene nada encima
const skyPoint = page => page.evaluate(() => {
  const busy = 'button, a, input, select, label, .tile, .gcase, .htile, .app-btn, .hints, .bar, .rail, .search, .tray, .vs';
  for (const el of document.querySelectorAll('.sky__it:not(.is-pop)')) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    const top = document.elementFromPoint(x, y);
    if (top && !top.closest(busy)) return { x, y };
  }
  return null;
});

test('tapping a background icon in empty space collects a coin', async () => {
  const { page, ctx } = await open({ view: 'home', reducedMotion: 'reduce' });
  assert.equal(await page.isVisible('#coins'), false);
  const pt = await skyPoint(page);
  assert.ok(pt, 'an icon is visible in empty space');
  await page.mouse.click(pt.x, pt.y);
  await page.waitForSelector('#coins:not([hidden])');
  assert.equal(await page.textContent('#coinsN'), '1');
  assert.equal(await page.evaluate(() => localStorage.getItem('click.coins')), '1');
  // Un clic en un juego no da monedas
  await page.click('#homeRow .htile >> nth=0');
  await page.waitForSelector('#sheet[open]');
  assert.equal(await page.evaluate(() => localStorage.getItem('click.coins')), '1');
  await ctx.close();
});

test('with reduced motion the background icons stand still', async () => {
  const { page, ctx } = await open({ view: 'home', reducedMotion: 'reduce' });
  const pos = () => page.$$eval('.sky__it svg', ss => ss.map(s => { const r = s.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.top)}`; }).join(' '));
  const a = await pos();
  await page.waitForTimeout(900);
  assert.equal(await pos(), a);
  await ctx.close();
});

test('icons hidden behind the side controllers cannot be popped', async () => {
  const { page, ctx } = await open({ view: 'home', reducedMotion: 'reduce' });
  // Coloca un icono justo detrás del mando izquierdo y haz clic ahí
  const pt = await page.evaluate(() => {
    const el = document.querySelector('.sky__it');
    const rail = document.querySelector('.rail--l').getBoundingClientRect();
    // Con animaciones reducidas todo cambio dura 1 ms: sin transición, la medida es la posición final
    el.style.transition = 'none';
    el.style.left = `${rail.left + 10}px`;
    el.style.setProperty('--y', '45vh');
    // Cada icono tiene tamaño y desvío al azar: se centra sobre el mando para que quede detrás de verdad
    const r0 = el.getBoundingClientRect();
    el.style.left = `${rail.left + 10 + (rail.left + rail.width / 2) - (r0.left + r0.width / 2)}px`;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.evaluate(() => document.addEventListener('click', e => { window.__hit = `${e.target.tagName}.${e.target.className}`; }, { capture: true, once: true }));
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(150);
  const hit = await page.evaluate(() => window.__hit);
  assert.equal(await page.evaluate(() => localStorage.getItem('click.coins')), null, `clic en ${hit} (${Math.round(pt.x)}, ${Math.round(pt.y)})`);
  await ctx.close();
});

test('a game opens as its case: the insert with the info on the left, the cartridge on the right', async () => {
  const { page, ctx, errors } = await open();
  await page.click('.tile >> nth=0');
  await page.waitForSelector('#sheet[open] .ocase');
  assert.equal(await page.locator('[data-box-toggle]').count(), 0);
  assert.equal(await page.locator('.ocase__paper #sheetTitle').count(), 1);
  assert.equal(await page.locator('.ocase__paper [data-act]').count(), 4);
  assert.equal(await page.locator('.ocase__tray .gcard').count(), 1);
  await page.waitForTimeout(1600);
  assert.equal(await page.locator('.ocase__flap').count(), 0, 'the swinging lid is gone once open');
  const paper = await page.locator('.ocase__paper').boundingBox();
  const tray = await page.locator('.ocase__tray').boundingBox();
  assert.ok(paper.x + paper.width <= tray.x + 1, 'insert on the left, tray on the right');
  assert.ok(await page.isVisible('#sheetTitle'));
  // Otro juego desde «Si te gusta, prueba»: cambia el cartucho y la hoja
  const first = await page.textContent('#sheetTitle');
  await page.locator('.d-similar button >> nth=0').click();
  await page.waitForFunction(t => document.querySelector('#sheetTitle').textContent !== t, first);
  assert.equal(await page.locator('.ocase__tray .gcard').count(), 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('on a phone the case opens with the tray on top and the insert below', async () => {
  const { page, ctx, errors } = await open({ ...devices['iPhone 13'] });
  await page.locator('.tile >> nth=0').tap();
  await page.waitForSelector('#sheet[open] .ocase');
  await page.waitForTimeout(1600);
  const paper = await page.locator('.ocase__paper').boundingBox();
  const tray = await page.locator('.ocase__tray').boundingBox();
  assert.ok(tray.y + tray.height <= paper.y + 1, 'tray above the insert');
  const vw = page.viewportSize().width;
  assert.ok(paper.x >= 0 && paper.x + paper.width <= vw, 'insert fits the screen');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('release calendar: opens from home, lists upcoming games by month, B goes back', async () => {
  const { page, ctx, errors } = await open({ view: 'home' });
  await page.click('#homeApps [data-app="calendar"]');
  await page.waitForSelector('#calendar:visible');
  assert.match(page.url(), /#lanzamientos$/);
  assert.ok(await page.locator('.cal__month').count() >= 1);
  assert.ok(await page.locator('.rel').count() >= 10);
  // El día de la semana va entero: «mar» bajo «Diciembre» se leería como marzo.
  const days = await page.locator('time.rel__date span').allTextContents();
  assert.ok(days.length >= 10);
  for (const d of days) assert.match(d, /^(lunes|martes|miércoles|jueves|viernes|sábado|domingo|sin día)$/);
  assert.ok(await page.isVisible('#calNext .gcase'), 'next release shows its case');
  // Lo espero
  const wish = page.locator('.rel [data-wish] >> nth=0');
  const id = await wish.getAttribute('data-wish');
  await wish.click();
  assert.equal(await wish.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('click.wish'))), [id]);
  await page.click('.cal [data-calf="wish"]', { force: true });
  assert.equal(await page.locator('.rel').count(), 1);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#home:visible');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('release calendar loads directly from its address', async () => {
  const { page, ctx } = await open({ view: 'home' });
  await page.goto(ORIGIN + '/#lanzamientos');
  await page.waitForSelector('#calendar:visible');
  assert.equal(await page.isVisible('#home'), false);
  assert.equal(await page.isVisible('.main'), false);
  await ctx.close();
});

test('no game case sits inside an inline box (Firefox would squash its ring and skip the tilt)', async () => {
  const { page, ctx } = await open({ view: 'catalog' });
  const inlineParents = () => [...document.querySelectorAll('.gcase')]
    .filter(c => c.offsetParent !== null || getComputedStyle(c).position === 'fixed')
    .map(c => c.parentElement)
    .filter(p => getComputedStyle(p).display === 'inline')
    .map(p => p.className);
  await page.waitForSelector('.tile .gcase');
  assert.deepEqual([...new Set(await page.evaluate(inlineParents))], []);
  await page.goto(ORIGIN + '/#lanzamientos');
  await page.waitForSelector('.rel .gcase');
  assert.deepEqual([...new Set(await page.evaluate(inlineParents))], []);
  await page.goto(ORIGIN + '/');
  await page.waitForSelector('.htile .gcase');
  assert.deepEqual([...new Set(await page.evaluate(inlineParents))], []);
  await ctx.close();
});

test('nothing is wider than a small 320px phone, on any view', async () => {
  const { page, ctx } = await open({ ...devices['iPhone SE'], view: 'home' });
  for (const hash of ['/', '/#juegos', '/#lanzamientos']) {
    await page.goto(ORIGIN + hash);
    await page.waitForTimeout(600);
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 320, `${hash} is ${w}px wide`);
  }
  await ctx.close();
});

// ---------- Catálogo completo (Supabase falso) ----------
function fakeSupabase(n = 100) {
  const rows = Array.from({ length: n }, (_, i) => ({
    id: 5000 + i, slug: `juego-${i}`, title: `Juego de prueba ${i}`, first_release: '2024-03-01', year: 2024,
    cover_id: null, critic_score: i % 3 ? 70 + (i % 30) : null, user_score: null, players_max: i % 4 ? 2 : null,
    hours_main: i % 5 ? 10 : null, modes: [], platforms: i % 2 ? ['switch'] : ['switch', 'switch-2'],
    genres: ['Aventura'], developer: i % 6 ? 'Estudio Falso' : null, popularity: n - i,
  }));
  const asked = [], writes = [];
  const account = {
    rows: [{ game_id: 5001, fav: true, own: false, done: false }], factors: [], aal: 'aal1', email: '',
    profile: { display_name: null, avatar: {}, banner: 'b-cielo', showcase: [], friend_code: 'CK-12345678', coins: 7, items: [], rules_accepted: false, suspended_until: null },
    claimed: false,
    // Amigos (0008): lo que contesta my_friends, perfiles de amigos y recomendaciones
    friends: { friends: [], incoming: [], outgoing: [], blocked: [], notices: [], mod: { moderator: false, needs_2fa: false, pending: 0 } },
    friendProfiles: {},
    messages: [],
    modQueue: [], // denuncias que ve quien modera (mod_queue)
    modErrors: [], // errores de la web que ve quien modera (mod_errors)
    modTeam: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Ana', code: 'CK-12345678', avatar: {}, me: true, two_step: true }],
    codes: { 'CK-66666666': { id: 'u6', name: 'Nuevo', avatar: {} } }, // quién tiene cada código (para mod_add)
  };
  const handler = async route => {
    const u = new URL(route.request().url());
    const p = u.searchParams;
    asked.push(u.pathname + u.search);
    const json = (body, total = body.length, off = 0) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify(body),
      headers: { 'content-range': `${off}-${off + body.length - 1}/${total}`, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' },
    });
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE' } });
    const cors = { 'access-control-allow-origin': '*' };
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    if (u.pathname.startsWith('/auth/v1/') || req.method() !== 'GET') writes.push({ method: req.method(), path: u.pathname, search: u.search, body });
    if (u.pathname === '/auth/v1/otp') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{}' });
    // Enlace del correo (PKCE): el código solo vale si llega con el verificador guardado al pedirlo
    if (u.pathname === '/auth/v1/token' && p.get('grant_type') === 'pkce') {
      if (body?.auth_code !== 'abc' || !body?.code_verifier) return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 400, error_code: 'flow_state_not_found', msg: 'invalid flow state' }) });
      body.email = 'ana@example.com';
    } else if (u.pathname === '/auth/v1/verify' && body?.token !== '123456') {
      return route.fulfill({ status: 403, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }) });
    }
    const user = () => ({ id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: account.email, app_metadata: {}, user_metadata: {}, factors: account.factors, created_at: '2026-12-01T00:00:00Z' });
    const session = () => {
      const now = Math.floor(Date.now() / 1000);
      const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
      const amr = [{ method: 'otp', timestamp: now }, ...(account.aal === 'aal2' ? [{ method: 'totp', timestamp: now }] : [])];
      const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user().id, exp: now + 3600, iat: now, role: 'authenticated', email: account.email, aud: 'authenticated', session_id: 's1', aal: account.aal, amr })}.ZmlybWE`;
      return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r1', user: user() };
    };
    const ok = obj => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(obj) });
    if (u.pathname === '/auth/v1/verify' || u.pathname === '/auth/v1/token') {
      account.email = body.email;
      account.aal = 'aal1';
      return ok(session());
    }
    // Verificación en dos pasos (TOTP): el código bueno es 654321
    if (u.pathname === '/auth/v1/user') return ok(user());
    if (u.pathname === '/auth/v1/factors' && req.method() === 'POST') {
      // Como Supabase: el nombre no se puede repetir
      if (account.factors.some(f => f.friendly_name === body.friendly_name)) return route.fulfill({ status: 422, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 422, error_code: 'mfa_factor_name_conflict', msg: 'A factor with the friendly name already exists' }) });
      const id = `f${account.factors.reduce((m, f) => Math.max(m, Number(f.id.slice(1)) || 0), 0) + 1}`;
      account.factors.push({ id, factor_type: 'totp', friendly_name: body.friendly_name, status: 'unverified', created_at: new Date().toISOString() });
      return ok({ id, type: 'totp', friendly_name: body.friendly_name, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>', secret: 'ABCDEF', uri: 'otpauth://totp/CLICK' } });
    }
    const fac = u.pathname.match(/^\/auth\/v1\/factors\/([^/]+)(?:\/(challenge|verify))?$/);
    if (fac && req.method() === 'DELETE') { account.factors = account.factors.filter(f => f.id !== fac[1]); return ok({ id: fac[1] }); }
    if (fac?.[2] === 'challenge') return ok({ id: 'c1', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (fac?.[2] === 'verify') {
      if (body?.code !== (account.codes?.[fac[1]] ?? '654321')) return route.fulfill({ status: 422, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 422, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' }) });
      account.factors = account.factors.map(f => (f.id === fac[1] ? { ...f, status: 'verified' } : f));
      account.aal = 'aal2';
      return ok(session());
    }
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
    if (u.pathname.startsWith('/auth/v1/')) return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: '{}' });
    const path = u.pathname.replace('/rest/v1/', '');
    // Funciones del perfil (0007)
    const pr = account.profile;
    if (path === 'rpc/my_profile') return ok(pr);
    if (path === 'rpc/claim_guest_coins') {
      const c = account.claimed ? 0 : Math.min(Math.max(body?.p_n ?? 0, 0), 100);
      account.claimed = true;
      pr.coins += c;
      return ok({ coins: pr.coins, claimed: c });
    }
    if (path === 'rpc/update_profile') {
      // el servidor falso prohíbe «malo»
      if (/malo/i.test(body?.p_name ?? '')) return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', details: null, hint: null, message: 'palabra' }) });
      Object.assign(pr, { display_name: (body.p_name ?? '').trim().replace(/\s+/g, ' ') || null, avatar: body.p_avatar, banner: body.p_banner, showcase: body.p_showcase ?? [] });
      return ok(pr);
    }
    if (path === 'rpc/buy_item') {
      const price = PIECES.find(x => x.id === body?.p_item)?.price ?? 0;
      if (pr.coins < price) return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', details: null, hint: null, message: 'sin_monedas' }) });
      pr.coins -= price;
      pr.items = [...pr.items, body.p_item].sort();
      return ok({ coins: pr.coins, items: pr.items });
    }
    if (path === 'rpc/earn_coins') {
      const g = Math.min(Math.max(body?.p_taps ?? 0, 0), 300);
      pr.coins += g;
      return ok({ coins: pr.coins, granted: g, left: 300 - g });
    }
    // Funciones de amigos (0008)
    const fr = account.friends;
    const refuse = message => route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', details: null, hint: null, message }) });
    if (path === 'rpc/my_friends') return ok(fr);
    if (path === 'rpc/send_friend_request') {
      if (body?.p_code === 'CK-00000000') return ok({ error: 'codigo' });
      fr.outgoing.unshift({ id: 900 + fr.outgoing.length, code: body.p_code });
      return ok({ status: 'sent' });
    }
    if (path === 'rpc/answer_friend_request') {
      const r = fr.incoming.find(x => x.id === body?.p_id);
      if (!r) return refuse('no_existe');
      fr.incoming = fr.incoming.filter(x => x !== r);
      if (body.p_accept) fr.friends.push({ id: r.user, name: r.name, avatar: r.avatar, code: r.code, unread: 0 });
      return ok(null);
    }
    if (path === 'rpc/cancel_friend_request') { fr.outgoing = fr.outgoing.filter(x => x.id !== body?.p_id); return ok(null); }
    if (path === 'rpc/remove_friend') { fr.friends = fr.friends.filter(x => x.id !== body?.p_user); return ok(null); }
    if (path === 'rpc/block_user') {
      const who = fr.friends.find(x => x.id === body?.p_user) ?? fr.incoming.map(x => ({ ...x, id: x.user })).find(x => x.id === body?.p_user);
      fr.friends = fr.friends.filter(x => x.id !== body?.p_user);
      fr.incoming = fr.incoming.filter(x => x.user !== body?.p_user);
      fr.blocked.unshift({ id: body.p_user, name: who?.name ?? null, avatar: who?.avatar ?? {} });
      return ok(null);
    }
    if (path === 'rpc/unblock_user') { fr.blocked = fr.blocked.filter(x => x.id !== body?.p_user); return ok(null); }
    if (path === 'rpc/friend_profile') {
      const f = account.friendProfiles[body?.p_user];
      return f && fr.friends.some(x => x.id === body.p_user) ? ok(f) : refuse('no_amigo');
    }
    // Chat (0009): mensajes de 50 en 50, lo más nuevo primero
    const shown = ({ with: _, ...m }) => (m.deleted ? { id: m.id, mine: m.mine, kind: m.kind, deleted: true, at: m.at } : { deleted: false, ...m });
    const nextId = () => 700 + account.messages.length;
    if (path === 'rpc/recommend_game') {
      if (!fr.friends.some(x => x.id === body?.p_user)) return refuse('no_amigo');
      if (pr.suspended_until) return refuse('suspendido');
      const m = { id: nextId(), with: body.p_user, mine: true, kind: 'game', game_id: body.p_game, body: null, at: new Date().toISOString() };
      account.messages.unshift(m);
      return ok(shown(m));
    }
    if (path === 'rpc/conversation') {
      const f = fr.friends.find(x => x.id === body?.p_user);
      if (!f) return refuse('no_amigo');
      f.unread = 0;
      return ok(account.messages.filter(m => m.with === body.p_user && (body.p_before == null || m.id < body.p_before))
        .sort((a, b) => b.id - a.id).slice(0, 50).map(shown));
    }
    if (path === 'rpc/export_my_data') return account.export === 'falla' ? route.fulfill({ status: 500, headers: cors, contentType: 'application/json', body: '{"message":"x"}' }) : ok(account.export ?? {});
    if (path === 'rpc/accept_rules') { pr.rules_accepted = true; return ok(null); }
    if (path === 'rpc/send_message') {
      if (!fr.friends.some(x => x.id === body?.p_to)) return refuse('no_amigo');
      if (pr.suspended_until) return refuse('suspendido');
      if (!pr.rules_accepted) return refuse('normas');
      if (account.holdOnSend) pr.chat_held = true;
      if (pr.chat_held) return refuse('en_revision');
      const m = { id: nextId(), with: body.p_to, mine: true, kind: 'text', body: body.p_body.trim().replace(/\s+/g, ' '), game_id: null, at: new Date().toISOString() };
      account.messages.unshift(m);
      return ok(shown(m));
    }
    if (path === 'rpc/delete_message') {
      const m = account.messages.find(x => x.id === body?.p_id && x.mine && !x.deleted);
      if (!m) return refuse('no_existe');
      Object.assign(m, { deleted: true, body: null, game_id: null });
      return ok(null);
    }
    if (path === 'rpc/mark_read') return ok(null);
    // Denuncias y avisos (0010)
    if (path === 'rpc/report_message' || path === 'rpc/report_name') return ok(null);
    if (path === 'rpc/seen_notice') {
      if (!fr.notices.some(n => n.id === body?.p_id)) return refuse('no_existe');
      fr.notices = fr.notices.filter(n => n.id !== body.p_id);
      return ok(null);
    }
    // Moderación (0010)
    if (path === 'rpc/log_client_error') return route.fulfill({ status: 204, headers: cors });
    if (path === 'rpc/mod_errors') return fr.mod?.moderator && !fr.mod.needs_2fa ? ok(account.modErrors) : refuse('no_moderador');
    if (path === 'rpc/mod_list') return fr.mod?.moderator && !fr.mod.needs_2fa ? ok(account.modTeam) : refuse('no_moderador');
    if (path === 'rpc/mod_add') {
      const code = String(body?.p_code ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^(?:CK)?(\d{8})$/, 'CK-$1');
      const who = account.codes[code];
      if (!who) return refuse('codigo');
      if (account.modTeam.some(m => m.code === code)) return refuse('ya_moderador');
      account.modTeam.push({ ...who, code, me: false, two_step: false });
      return route.fulfill({ status: 204, headers: cors });
    }
    if (path === 'rpc/mod_remove') {
      account.modTeam = account.modTeam.filter(m => m.id !== body?.p_user);
      return route.fulfill({ status: 204, headers: cors });
    }
    if (path === 'rpc/mod_queue') return fr.mod?.moderator && !fr.mod.needs_2fa ? ok(account.modQueue) : refuse('no_moderador');
    if (path === 'rpc/mod_resolve') {
      if (!account.modQueue.some(r => r.id === body?.p_report)) return refuse('no_existe');
      // Como el servidor: se cierran también las demás denuncias del mismo mensaje
      const r0 = account.modQueue.find(r => r.id === body.p_report);
      account.modQueue = account.modQueue.filter(r => r.id !== r0.id && !(r0.kind === 'message' && r.kind === 'message' && r.snapshot.message.id === r0.snapshot.message.id));
      fr.mod.pending = account.modQueue.length;
      return ok(null);
    }
    if (path === 'rpc/mod_lift') {
      const hit = account.modQueue.filter(r => r.target.id === body?.p_user && r.target.suspended_until);
      if (!hit.length) return refuse('no_existe');
      for (const r of hit) r.target.suspended_until = null;
      return ok(null);
    }
    if (req.method() !== 'GET') return route.fulfill({ status: path.startsWith('rpc/') ? 200 : 201, headers: cors, contentType: 'application/json', body: path.startsWith('rpc/') ? 'null' : '[]' });
    if (path === 'user_games') return json(account.rows);
    if (path === 'profiles') {
      const one = /vnd\.pgrst\.object/.test(req.headers().accept ?? '');
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(one ? { coins: account.profile.coins } : [{ coins: account.profile.coins }]) });
    }
    if (path === 'genres') return json([{ name_es: 'Aventura', name_en: 'Adventure' }]);
    if (path === 'games') return json([{ summary_en: null, blurb_es: 'Una descripción traída de la base de datos.', artwork_ids: [], screenshot_ids: [], hours_complete: null }]);
    let list = rows;
    if (path === 'rpc/search_games') list = rows.filter(r => r.title.toLowerCase().includes(p.get('q').toLowerCase()));
    const eq = p.get('id')?.match(/^eq\.(\d+)$/), inn = p.get('id')?.match(/^in\.\((.*)\)$/);
    if (eq) list = list.filter(r => r.id === Number(eq[1]));
    if (inn) list = list.filter(r => inn[1].split(',').map(Number).includes(r.id));
    const off = Number(p.get('offset') ?? 0), lim = Number(p.get('limit') ?? list.length);
    return json(list.slice(off, off + lim), list.length, off);
  };
  return { handler, asked, writes, account };
}

test('with the full catalog online: pages of 48, missing data shown as a dash, detail text loads afterwards', async () => {
  const fake = fakeSupabase(100);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(ctx, { supabase: fake.handler });
  await ctx.addInitScript(() => localStorage.setItem('click.booted', 'true'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(ORIGIN + '/#juegos');
  await page.waitForSelector('.tile[data-id="5000"]');
  assert.equal(await page.locator('.tile').count() >= 48, true);
  assert.match(await page.textContent('#status'), /100 juegos/);
  assert.equal(await page.isVisible('#offlineNote'), false);
  assert.ok(fake.asked.some(a => a.includes('order=popularity.desc')), 'ordered by popularity');
  // Juego sin nota ni jugadores ni estudio: se ve un guion, no "null"
  await page.click('.tile[data-id="5000"]');
  await page.waitForSelector('#sheet[open] .ocase');
  await page.waitForFunction(() => document.querySelector('#sheet .d-blurb')?.textContent.includes('base de datos'));
  const text = await page.textContent('#sheet');
  assert.doesNotMatch(text, /null|undefined|NaN/);
  assert.match(await page.textContent('#sheet .d-stats'), /—/);
  assert.equal(await page.locator('#sheet .ocase__score').count(), 0);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  // Buscar pregunta al servidor
  await page.fill('#q', 'prueba 7');
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 11);
  assert.ok(fake.asked.some(a => a.startsWith('/rest/v1/rpc/search_games')));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: sign in with an emailed code, lists join the account, changes are saved, the account can be deleted', async () => {
  const fake = fakeSupabase(100);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(ctx, { supabase: fake.handler });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('click.booted', 'true'); localStorage.setItem('click.done', '["5002"]'); } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(ORIGIN + '/#juegos');
  await page.waitForSelector('.tile[data-id="5000"]');
  await page.click('#userBtn');
  await page.waitForSelector('#acctDlg[open] #acctEmail:not([hidden])');
  // Solo se ve un paso cada vez
  assert.equal(await page.isVisible('#acctCode'), false);
  assert.equal(await page.isVisible('#acctIn'), false);
  // Sin las dos casillas no se envía nada
  await page.fill('#acctEmail input[type="email"]', 'ana@example.com');
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForTimeout(200);
  assert.equal(fake.writes.filter(w => w.path === '/auth/v1/otp').length, 0);
  await page.check('#acctAge');
  await page.check('#acctPrivacy');
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForSelector('#acctCode:not([hidden])');
  const otp = fake.writes.find(w => w.path === '/auth/v1/otp');
  assert.equal(otp.body.email, 'ana@example.com');
  assert.equal(otp.body.data.mayor_14, true);
  assert.match(await page.textContent('#acctCode'), /ana@example\.com/);
  // Código equivocado: se dice claramente
  await page.fill('#acctCode input', '000000');
  await page.click('#acctCode button[type="submit"]');
  await page.waitForFunction(() => /no vale|caducado/.test(document.querySelector('#acctCode [role="status"]').textContent));
  await page.fill('#acctCode input', '123456');
  await page.click('#acctCode button[type="submit"]');
  await page.waitForSelector('#acctIn:not([hidden])');
  assert.match(await page.textContent('#acctIn'), /ana@example\.com/);
  // Lo de la cuenta llega a este aparato y lo de este aparato sube a la cuenta
  await page.waitForFunction(() => document.querySelector('[data-count="fav"]').textContent === '1');
  await page.waitForFunction(() => document.querySelector('#coinsN').textContent === '7');
  assert.ok(fake.writes.some(w => w.path === '/rest/v1/user_games' && w.method === 'POST' && JSON.stringify(w.body).includes('"game_id":5002') && JSON.stringify(w.body).includes('"done":true')));
  assert.match(await page.getAttribute('#userBtn', 'aria-label'), /ana@example\.com/);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#acctDlg', { state: 'hidden' });
  assert.match(page.url(), /#juegos$/, 'Esc closes the window without leaving the catalog');
  // Al volver a la web sigues dentro
  await page.reload();
  await page.waitForFunction(() => /ana@example\.com/.test(document.getElementById('userBtn').getAttribute('aria-label')));
  await page.waitForSelector('.tile[data-id="5000"]');
  // Un cambio nuevo se guarda solo
  await page.click('.tile[data-id="5000"]');
  await page.waitForSelector('#sheet[open] [data-act="fav"]');
  await page.click('#sheet [data-act="fav"]');
  await page.waitForTimeout(700);
  assert.ok(fake.writes.some(w => w.path === '/rest/v1/user_games' && JSON.stringify(w.body).includes('"game_id":5000') && JSON.stringify(w.body).includes('"fav":true')));
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  // Borrar la cuenta: pide confirmación y deja las listas en este aparato
  await page.click('#userBtn');
  await page.waitForSelector('#acctIn:not([hidden])');
  await page.click('#tabSeguridad');
  await page.click('#acctDelBox summary');
  await page.click('#acctDel');
  await page.waitForSelector('#acctEmail:not([hidden])');
  assert.ok(fake.writes.some(w => w.path === '/rest/v1/rpc/delete_my_account'));
  assert.match(await page.textContent('#acctDlg [role="status"]:not(:empty)'), /borrad/i);
  assert.equal(await page.textContent('[data-count="fav"]'), '2');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: signed-in taps are counted by the server in batches, not on the device', async () => {
  const fake = fakeSupabase(100);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
  await serve(ctx, { supabase: fake.handler });
  await ctx.addInitScript(() => { localStorage.setItem('click.booted', 'true'); localStorage.setItem('click.coins', '3'); window.__CLICK_TURNSTILE__ = 'clave-prueba'; });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(ORIGIN + '/#inicio');
  await page.waitForSelector('#homeRow .htile');
  await page.click('#userBtn');
  await page.fill('#acctEmail input[type="email"]', 'ana@example.com');
  await page.check('#acctAge');
  await page.check('#acctPrivacy');
  await page.click('#acctEmail button[type="submit"]');
  await page.fill('#acctCode input', '123456');
  await page.click('#acctCode button[type="submit"]');
  // Las 3 monedas de invitado pasan a la cuenta (7 + 3)
  await page.waitForFunction(() => document.querySelector('#coinsN').textContent === '10');
  assert.deepEqual(fake.writes.find(w => w.path === '/rest/v1/rpc/claim_guest_coins').body, { p_n: 3 });
  assert.equal(await page.evaluate(() => localStorage.getItem('click.coins')), '0');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#acctDlg', { state: 'hidden' });
  for (let i = 0; i < 2; i++) {
    const pt = await skyPoint(page);
    assert.ok(pt, 'an icon is visible in empty space');
    await page.mouse.click(pt.x, pt.y);
  }
  await page.waitForFunction(() => document.querySelector('#coinsN').textContent === '12');
  assert.equal(await page.evaluate(() => localStorage.getItem('click.coins')), '0');
  const earns = () => fake.writes.filter(w => w.path === '/rest/v1/rpc/earn_coins');
  for (let t = 0; t < 80 && !earns().length; t++) await page.waitForTimeout(100);
  assert.deepEqual(earns().map(w => w.body), [{ p_taps: 2 }], 'una sola tanda con los dos toques');
  assert.equal(await page.textContent('#coinsN'), '12');
  assert.deepEqual(errors, []);
  await ctx.close();
});

async function accountPage({ turnstile, key = 'clave-prueba', n = 100 } = {}) {
  const fake = fakeSupabase(n);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(ctx, { supabase: fake.handler, turnstile });
  await ctx.addInitScript(k => {
    localStorage.setItem('click.booted', 'true');
    window.__CLICK_TURNSTILE__ = k;
    // Tiempo real falso: la prueba llama a window.__live.onInsert(fila) como lo haría Supabase
    window.__CLICK_LIVE__ = { start(h) { window.__live = h; }, stop() { window.__live = null; } };
  }, key);
  const page = await ctx.newPage();
  const asked = [];
  page.on('request', r => { if (r.url().includes('challenges.cloudflare.com')) asked.push(r.url()); });
  await page.goto(ORIGIN + '/#juegos');
  await page.waitForSelector('.tile[data-id="5000"]');
  await page.click('#userBtn');
  await page.waitForSelector('#acctDlg[open] #acctEmail:not([hidden])');
  await page.fill('#acctEmail input[type="email"]', 'ana@example.com');
  await page.check('#acctAge');
  await page.check('#acctPrivacy');
  return { fake, ctx, page, asked };
}

// Entra con el código del correo y deja abierta «Tu cuenta»
async function profilePage({ coins, setup, n } = {}) {
  const { fake, ctx, page } = await accountPage({ turnstile: 'ok', n });
  if (coins != null) fake.account.profile.coins = coins;
  setup?.(fake.account);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.click('#acctEmail button[type="submit"]');
  await page.fill('#acctCode input', '123456');
  await page.click('#acctCode button[type="submit"]');
  await page.waitForSelector('#acctIn:not([hidden])');
  await page.waitForFunction(() => document.querySelector('#profCode')?.textContent.startsWith('CK-'));
  return { fake, ctx, page, errors };
}
const rpcBodies = (fake, fn) => fake.writes.filter(w => w.path === `/rest/v1/rpc/${fn}`).map(w => w.body);

test('profile: shows the friend code, saves a tidy name and puts the avatar in the top bar', async () => {
  const { fake, ctx, page, errors } = await profilePage();
  assert.equal(await page.getAttribute('#tabPerfil', 'aria-selected'), 'true');
  assert.equal(await page.textContent('#profCode'), 'CK-12345678');
  assert.equal(await page.locator('#userBtn svg[viewBox="0 0 100 100"]').count(), 1, 'el avatar sale arriba');
  await page.fill('#profName', '  Ana   Pro ');
  await page.click('#profSave');
  await page.waitForFunction(() => /Guardado/.test(document.querySelector('#panPerfil [role="status"]').textContent));
  assert.equal(rpcBodies(fake, 'update_profile').at(-1).p_name, 'Ana Pro');
  assert.equal(await page.inputValue('#profName'), 'Ana Pro');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('profile: a name with a bad word shows the server message; a bad format is caught before sending', async () => {
  const { fake, ctx, page, errors } = await profilePage();
  await page.fill('#profName', 'ab');
  await page.click('#profSave');
  await page.waitForFunction(() => /de 3 a 20/i.test(document.querySelector('#panPerfil [role="status"]').textContent));
  assert.equal(rpcBodies(fake, 'update_profile').length, 0);
  assert.equal(await page.getAttribute('#profName', 'aria-invalid'), 'true');
  // Lo que la web no conoce, lo para el servidor y se ve su mensaje
  await page.fill('#profName', 'Señor Malo');
  await page.click('#profSave');
  await page.waitForFunction(() => /no está permitido/.test(document.querySelector('#panPerfil [role="status"]').textContent));
  // (el navegador apunta el 400 del servidor en la consola; eso es lo esperado)
  assert.deepEqual(errors.filter(e => !/status of 400/.test(e)), []);
  await ctx.close();
});

test('tabs: arrow keys move between Perfil, Amigos, Avatar, Tienda and Seguridad', async () => {
  const { ctx, page, errors } = await profilePage();
  await page.focus('#tabPerfil');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getAttribute('#tabAmigos', 'aria-selected'), 'true');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getAttribute('#tabAvatar', 'aria-selected'), 'true');
  assert.equal(await page.isVisible('#panAvatar'), true);
  assert.equal(await page.isVisible('#panPerfil'), false);
  await page.keyboard.press('End');
  assert.equal(await page.getAttribute('#tabSeguridad', 'aria-selected'), 'true');
  assert.match(await page.textContent('#panSeguridad'), /ana@example\.com/);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getAttribute('#tabPerfil', 'aria-selected'), 'true');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('tabs: the five tabs fit on a 375 px phone without cutting a label, even with a badge', async () => {
  const { ctx, page, errors } = await profilePage({ setup: a => { a.friends.friends = [{ id: 'u2', name: 'Leo', avatar: {}, code: 'CK-22222222', unread: 12 }]; } });
  await page.setViewportSize({ width: 375, height: 760 });
  await page.waitForSelector('#tabBadge:not([hidden])');
  const cut = await page.$$eval('.ptab', tabs => tabs.filter(t => t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().right > t.parentElement.getBoundingClientRect().right + 1).map(t => t.textContent));
  assert.deepEqual(cut, []);
  assert.deepEqual(errors, []);
  await ctx.close();
});

const LEO = { id: 'u2', name: 'Leo', avatar: { hair: 'h-corto' }, code: 'CK-22222222' };
const statusOf = (page, pan) => page.textContent(`${pan} > [role="status"]`);

test('friends: send a request by code and cancel it', async () => {
  const { fake, ctx, page, errors } = await profilePage();
  await page.click('#tabAmigos');
  await page.fill('#frCode', 'ck 8765 4321');
  await page.click('#frAdd button[type="submit"]');
  await page.waitForSelector('#frOut li');
  assert.equal(rpcBodies(fake, 'send_friend_request').at(-1).p_code, 'CK-87654321');
  assert.match(await page.textContent('#frOut'), /Esperando a CK-87654321/);
  assert.equal(await page.inputValue('#frCode'), '', 'el campo se vacía');
  await page.click('#frOut [data-cancel]');
  await page.waitForFunction(() => !document.querySelector('#frOut li'));
  assert.deepEqual(rpcBodies(fake, 'cancel_friend_request').at(-1), { p_id: 900 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('friends: a code that is not a code, or nobody has, says what went wrong', async () => {
  const { fake, ctx, page, errors } = await profilePage();
  await page.click('#tabAmigos');
  await page.fill('#frCode', 'CK-123');
  await page.click('#frAdd button[type="submit"]');
  assert.match(await statusOf(page, '#panAmigos'), /CK- y 8 cifras/);
  assert.equal(rpcBodies(fake, 'send_friend_request').length, 0, 'lo que no es un código no gasta intentos');
  assert.equal(await page.getAttribute('#frCode', 'aria-invalid'), 'true');
  await page.fill('#frCode', 'CK-00000000');
  await page.click('#frAdd button[type="submit"]');
  await page.waitForFunction(() => /No hay nadie con ese código/.test(document.querySelector('#panAmigos > [role="status"]').textContent));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('friends: accept an incoming request; the badge counts it until then', async () => {
  const { fake, ctx, page, errors } = await profilePage({ setup: a => { a.friends.incoming = [{ id: 31, user: 'u2', name: 'Leo', avatar: {}, code: 'CK-22222222' }]; } });
  await page.waitForSelector('#userBadge:not([hidden])');
  assert.equal(await page.textContent('#userBadge'), '1');
  assert.match(await page.getAttribute('#userBtn', 'aria-label'), /1 aviso$/);
  assert.equal(await page.locator('#userBtn svg[viewBox="0 0 100 100"]').count(), 1, 'el avatar sigue arriba junto al aviso');
  await page.click('#tabAmigos');
  assert.match(await page.textContent('#frIn'), /Leo/);
  await page.click('#frIn [data-accept]');
  await page.waitForSelector('#frList [data-friend="u2"]');
  assert.deepEqual(rpcBodies(fake, 'answer_friend_request').at(-1), { p_id: 31, p_accept: true });
  assert.equal(await page.isHidden('#userBadge'), true);
  assert.doesNotMatch(await page.getAttribute('#userBtn', 'aria-label'), /aviso/);
  assert.equal(await page.isHidden('#frInBox'), true, 'sin solicitudes no se enseña el apartado');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('friends: unread recommendations show on the friend and in the badge', async () => {
  const { ctx, page, errors } = await profilePage({ setup: a => { a.friends.friends = [{ ...LEO, unread: 2 }]; } });
  await page.waitForSelector('#userBadge:not([hidden])');
  assert.equal(await page.textContent('#userBadge'), '2');
  await page.click('#tabAmigos');
  assert.match(await page.textContent('#frList [data-friend="u2"]'), /2 sin leer/);
  assert.equal(await page.isHidden('#frEmpty'), true);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('friends: with no friends there is an invitation; unblock from the blocked list', async () => {
  const { fake, ctx, page, errors } = await profilePage({ setup: a => { a.friends.blocked = [{ id: 'u9', name: null, avatar: {} }]; } });
  await page.click('#tabAmigos');
  assert.match(await page.textContent('#frEmpty'), /Todavía no tienes amigos/);
  await page.click('#frBlockedBox summary');
  assert.match(await page.textContent('#frBlocked'), /Jugador/);
  await page.click('#frBlocked [data-unblock]');
  await page.waitForFunction(() => !document.querySelector('#frBlocked li'));
  assert.deepEqual(rpcBodies(fake, 'unblock_user').at(-1), { p_user: 'u9' });
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Leo es amigo, con 150 favoritos (más de lo que cabe en una sola petición al catálogo)
const withLeo = (extra = {}) => a => {
  a.rows = [{ game_id: 5001, fav: true, own: false, done: false }, { game_id: 5002, fav: true, own: false, done: false }, { game_id: 5003, fav: false, own: true, done: false }];
  a.friends.friends = [{ ...LEO, unread: 0 }];
  a.friendProfiles.u2 = { ...LEO, banner: 'b-cielo', showcase: [5004], lists: { fav: Array.from({ length: 150 }, (_, i) => 5000 + i), own: [5001], done: [] } };
  Object.assign(a, extra);
};
// La ventana de Leo se abre en el chat; su perfil y sus listas están en la pestaña «Perfil»
async function openChat(page) {
  await page.click('#tabAmigos');
  await page.click('#frList [data-friend="u2"]');
  await page.waitForSelector('#friendDlg[open] #frPanChat .chat__list');
}
async function openLeo(page) {
  await openChat(page);
  await page.click('#frTabPerfil');
  await page.waitForSelector('#friendDlg[open] #frShelf [data-open]');
}
const ruled = (extra = {}) => a => { withLeo(extra)(a); a.profile.rules_accepted = true; };

test('friends: open a friend, see their shelf and compare lists', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: withLeo() });
  await openLeo(page);
  assert.equal(await page.textContent('#friendTitle'), 'Leo');
  assert.match(await page.textContent('#friendBody'), /CK-22222222/);
  await page.waitForFunction(() => document.querySelectorAll('#frShelf [data-open]').length === 150);
  assert.equal(await page.locator('#friendBody .fr__show [data-open="5004"]').count(), 1, 'sus 3 juegos');
  const sizes = fake.asked.filter(a => a.includes('id=in.(')).map(a => decodeURIComponent(a).match(/id=in\.\(([^)]*)\)/)[1].split(',').length);
  assert.ok(sizes.length && Math.max(...sizes) <= 100, `peticiones de ${sizes.join(', ')} juegos`);
  const group = g => page.locator(`#frShelf [data-group="${g}"] [data-open]`).count();
  await page.click('#friendBody [data-mode="comparar"]');
  assert.equal(await group('both'), 2);
  assert.equal(await group('onlyThem'), 148);
  assert.equal(await group('onlyMe'), 0);
  assert.match(await page.textContent('#frShelf [data-group="onlyMe"]'), /Ninguno/);
  assert.match(await page.textContent('#frShelf [data-group="onlyThem"]'), /Solo Leo/);
  await page.click('#friendBody [data-list="own"]');
  assert.equal(await group('both'), 0);
  assert.equal(await group('onlyThem'), 1);
  assert.equal(await group('onlyMe'), 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: a recommended game shows as a card that opens the game sheet over the friend window', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: withLeo({ messages: [{ id: 1, with: 'u2', mine: false, kind: 'game', game_id: 5000, body: null, at: '2026-12-10T10:00:00Z' }] }) });
  await openChat(page);
  await page.waitForSelector('#chatList .msg--theirs [data-open="5000"]');
  assert.match(await page.textContent('#chatList .msg--theirs'), /Te recomienda/);
  await page.click('#chatList [data-open="5000"]');
  await page.waitForSelector('#sheet[open] .ocase');
  assert.equal(await page.textContent('#sheetTitle'), 'Juego de prueba 0');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#sheet').open);
  assert.equal(await page.evaluate(() => document.querySelector('#friendDlg').open), true, 'la ventana del amigo sigue abierta');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: with no messages yet, it says how to start', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: ruled() });
  await openChat(page);
  await page.waitForFunction(() => /Todavía no os habéis escrito/.test(document.querySelector('#chatList')?.textContent ?? ''));
  assert.equal(await page.getAttribute('#frTabChat', 'aria-selected'), 'true', 'se abre en el chat');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: accept the rules once, then Enter sends a tidy message that shows as mine', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: withLeo() });
  await openChat(page);
  await page.waitForSelector('#chatRules [data-accept-rules]');
  assert.equal(await page.locator('#chatForm').count(), 0, 'sin aceptar las normas no hay dónde escribir');
  assert.equal(await page.getAttribute('#chatRules a', 'href'), 'normas.html');
  await page.click('#chatRules [data-accept-rules]');
  await page.waitForSelector('#chatText');
  assert.equal(rpcBodies(fake, 'accept_rules').length, 1);
  await page.fill('#chatText', '  hola   Leo ');
  assert.equal(await page.textContent('#chatCount'), '13/500');
  await page.press('#chatText', 'Enter');
  await page.waitForSelector('#chatList .msg--mine');
  assert.deepEqual(rpcBodies(fake, 'send_message').at(-1), { p_to: 'u2', p_body: 'hola Leo' });
  assert.match(await page.textContent('#chatList .msg--mine'), /hola Leo/);
  assert.equal(await page.inputValue('#chatText'), '');
  await page.fill('#chatText', 'línea uno');
  await page.press('#chatText', 'Shift+Enter');
  assert.equal(rpcBodies(fake, 'send_message').length, 1, 'Mayúsculas+Intro no envía');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: a phone number is stopped before sending, and the text stays', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: ruled() });
  await openChat(page);
  await page.fill('#chatText', 'llámame al 612 345 678');
  await page.click('#chatForm button[type="submit"]');
  await page.waitForFunction(() => /teléfono/.test(document.querySelector('#chatSay').textContent));
  assert.equal(rpcBodies(fake, 'send_message').length, 0);
  assert.equal(await page.inputValue('#chatText'), 'llámame al 612 345 678');
  assert.deepEqual(errors, []);
  await ctx.close();
});

const liveRow = (extra = {}) => ({ id: 950, from_id: 'u2', to_id: '00000000-0000-4000-8000-000000000001', kind: 'text', body: '¿jugamos?', game_id: null, created_at: new Date().toISOString(), deleted_at: null, read_at: null, ...extra });

test('chat: a live message from the open friend appears once, is marked read and adds no badge', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: ruled() });
  await openChat(page);
  const row = liveRow();
  await page.evaluate(r => window.__live.onInsert(r), row);
  await page.waitForSelector('#chatList .msg--theirs');
  await page.evaluate(r => window.__live.onInsert(r), row);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#chatList .msg--theirs').count(), 1, 'sin repetir');
  assert.match(await page.textContent('#chatList .msg--theirs'), /¿jugamos\?/);
  assert.deepEqual(rpcBodies(fake, 'mark_read').at(-1), { p_user: 'u2' });
  assert.equal(await page.isHidden('#userBadge'), true);
  await page.evaluate(r => window.__live.onUpdate({ ...r, body: null, deleted_at: new Date().toISOString() }), row);
  await page.waitForFunction(() => /Mensaje borrado/.test(document.querySelector('#chatList .msg--theirs').textContent));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: a live message while no chat is open lights the badge', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: ruled() });
  await page.waitForSelector('#frList [data-friend="u2"]', { state: 'attached' });
  assert.equal(await page.isHidden('#userBadge'), true);
  fake.account.friends.friends[0].unread = 1;
  await page.evaluate(r => window.__live.onInsert(r), liveRow());
  await page.waitForSelector('#userBadge:not([hidden])');
  assert.equal(await page.textContent('#userBadge'), '1');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: delete my own message; it stays as «Mensaje borrado»', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: ruled({ messages: [{ id: 10, with: 'u2', mine: true, kind: 'text', body: 'me equivoqué', game_id: null, at: '2026-12-11T10:00:00Z' }] }) });
  await openChat(page);
  await page.click('#chatList [data-msg="10"] .msg__more');
  await page.click('#chatList [data-msg="10"] [data-del]');
  await page.waitForFunction(() => /Mensaje borrado/.test(document.querySelector('#chatList [data-msg="10"]').textContent));
  assert.deepEqual(rpcBodies(fake, 'delete_message').at(-1), { p_id: 10 });
  assert.doesNotMatch(await page.textContent('#chatList'), /me equivoqué/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: recommend one of my games from the chat', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: ruled() });
  await openChat(page);
  await page.click('#chatForm [data-pick]');
  await page.waitForSelector('#chatPick [data-rec-game="5001"]');
  await page.click('#chatPick [data-rec-game="5001"]');
  await page.waitForSelector('#chatList .msg--mine [data-open="5001"]');
  assert.deepEqual(rpcBodies(fake, 'recommend_game').at(-1), { p_user: 'u2', p_game: 5001 });
  assert.equal(await page.isHidden('#chatPick'), true, 'el selector se cierra');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: a suspended account sees until when it cannot write', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: a => { ruled()(a); a.profile.suspended_until = '2026-12-19T10:00:00Z'; } });
  await openChat(page);
  await page.waitForSelector('#chatLocked');
  assert.match(await page.textContent('#chatLocked'), /suspendida hasta el 19 dic/);
  assert.equal(await page.locator('#chatForm').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: an account whose chat is paused by reports sees why and cannot write', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: a => { ruled()(a); a.profile.chat_held = true; } });
  await openChat(page);
  await page.waitForSelector('#chatLocked');
  assert.match(await page.textContent('#chatLocked'), /en pausa/);
  assert.match(await page.textContent('#chatLocked'), /moderación/);
  assert.equal(await page.locator('#chatForm').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: if the chat gets paused while open, sending says so and the box is replaced', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: a => { ruled()(a); a.holdOnSend = true; } });
  await openChat(page);
  await page.fill('#chatText', 'hola');
  await page.press('#chatText', 'Enter');
  await page.waitForSelector('#chatLocked');
  assert.match(await page.textContent('#chatLocked'), /en pausa/);
  assert.equal(rpcBodies(fake, 'send_message').length, 1);
  assert.deepEqual(errors.filter(e => !/status of 400/.test(e)), [], 'solo el rechazo esperado del servidor');
  await ctx.close();
});

test('moderation: a person whose chat was paused automatically is marked in the queue', async () => {
  const { ctx, page, errors } = await modPage(a => { MODERATOR(a); a.modQueue[0].target.chat_held = true; });
  await page.waitForSelector('article[data-report="41"]');
  assert.match(await page.textContent('article[data-report="41"]'), /Chat en pausa/);
  assert.doesNotMatch(await page.textContent('article[data-report="42"]'), /Chat en pausa/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Una conversación de verdad: ayer y hoy, mensajes seguidos de la misma persona, un juego y uno borrado
const ME = '00000000-0000-4000-8000-000000000001';
const talk = (extra = []) => {
  const now = Date.now(), H = 3600e3, M = 60e3;
  const at = ms => new Date(now - ms).toISOString();
  return [
    { id: 1, mine: false, kind: 'text', body: '¿Has visto lo nuevo que sale este mes?', at: at(26 * H) },
    { id: 2, mine: true, kind: 'text', body: 'Sí, lo tengo en la lista', at: at(25.9 * H), read: true },
    { id: 3, mine: false, kind: 'game', game_id: 5003, body: null, at: at(25.8 * H) },
    { id: 4, mine: false, kind: 'text', body: 'Este también está muy bien, lo terminé en dos semanas y me gustó muchísimo, sobre todo el final', at: at(3 * H) },
    { id: 5, mine: false, kind: 'text', body: '¿Jugamos luego?', at: at(3 * H - 1 * M) },
    { id: 6, mine: false, kind: 'text', body: 'Te espero a las 6', at: at(3 * H - 2 * M) },
    { id: 7, mine: true, kind: 'text', body: 'Vale, a las 6 me conecto', at: at(2 * H), read: true },
    { id: 8, mine: true, kind: 'text', body: 'Pero primero hago los deberes', at: at(2 * H - 1 * M), read: true },
    { id: 9, mine: true, kind: 'text', body: 'Y luego ceno', at: at(2 * H - 2 * M), read: false },
    ...extra,
  ].map(m => ({ with: 'u2', game_id: null, ...m }));
};
const atBottom = page => page.evaluate(() => { const l = document.getElementById('chatList'); return l.scrollHeight - l.scrollTop - l.clientHeight < 2; });

test('chat: opening a chat shows the very last message, and it stays in view while writing several lines', async () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: 100 + i, mine: i % 2 === 0, kind: 'text', body: `mensaje ${i}`, at: new Date(Date.now() - (30 - i) * 60e3).toISOString() }));
  const { ctx, page, errors } = await profilePage({ n: 200, setup: ruled({ messages: talk(many) }) });
  await openChat(page);
  await page.waitForSelector('#chatText');
  await page.waitForTimeout(150);
  assert.ok(await atBottom(page), 'se ve el último mensaje');
  await page.fill('#chatText', 'uno\ndos\ntres\ncuatro\ncinco');
  await page.waitForTimeout(150);
  assert.ok(await atBottom(page), 'al crecer la caja de escribir, el último mensaje sigue a la vista');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: messages in a row from the same person are grouped, with the time only on the last one', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: ruled({ messages: talk() }) });
  await openChat(page);
  await page.waitForSelector('#chatList [data-msg="9"]');
  const cls = id => page.getAttribute(`#chatList [data-msg="${id}"]`, 'class');
  assert.doesNotMatch(await cls(4), /msg--cont/, 'el primero del grupo');
  assert.match(await cls(5), /msg--cont/);
  assert.match(await cls(6), /msg--cont/);
  assert.doesNotMatch(await cls(7), /msg--cont/, 'cambia quien escribe');
  assert.doesNotMatch(await cls(3), /msg--cont/, 'de otro día');
  // a la vista = ocupa sitio en pantalla (la de .sr-only mide 1 px y solo la oyen los lectores de pantalla)
  const timeShown = async id => ((await page.locator(`#chatList [data-msg="${id}"] time`).boundingBox())?.width ?? 0) > 1;
  assert.equal(await timeShown(4), false);
  assert.equal(await timeShown(5), false);
  assert.equal(await timeShown(6), true, 'la hora va en el último del grupo');
  assert.equal(await page.locator('#chatList [data-msg="4"] time').count(), 1, 'la hora sigue ahí para los lectores de pantalla');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: the options button stays beside a long message, also on a phone', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: ruled({ messages: talk() }) });
  await page.setViewportSize({ width: 390, height: 780 });
  await openChat(page);
  await page.waitForSelector('#chatList [data-msg="9"]');
  for (const id of [4, 8]) {
    await page.locator(`#chatList [data-msg="${id}"]`).scrollIntoViewIfNeeded();
    const bubble = await page.locator(`#chatList [data-msg="${id}"] .msg__bubble`).boundingBox();
    const more = await page.locator(`#chatList [data-msg="${id}"] .msg__more`).boundingBox();
    const mid = more.y + more.height / 2;
    assert.ok(mid > bubble.y && mid < bubble.y + bubble.height, `el botón del mensaje ${id} está a la altura de la burbuja`);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: «Visto» goes under my last message once my friend has read it, and moves live', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: ruled({ messages: talk() }) });
  await openChat(page);
  await page.waitForSelector('#chatList [data-msg="9"]');
  assert.equal(await page.locator('#chatList .msg__seen').count(), 1, 'solo una vez');
  assert.equal(await page.locator('#chatList [data-msg="8"] .msg__seen').count(), 1, 'en el último que ha visto');
  assert.match(await page.textContent('#chatList [data-msg="8"] .msg__seen'), /Visto/);
  await page.evaluate(r => window.__live.onUpdate(r), { id: 9, from_id: ME, to_id: 'u2', kind: 'text', body: 'Y luego ceno', game_id: null, created_at: new Date().toISOString(), deleted_at: null, read_at: new Date().toISOString() });
  await page.waitForSelector('#chatList [data-msg="9"] .msg__seen');
  assert.equal(await page.locator('#chatList .msg__seen').count(), 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: a new message while reading older ones shows a button to jump down', async () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: 100 + i, mine: i % 2 === 0, kind: 'text', body: `mensaje ${i}`, at: new Date(Date.now() - (30 - i) * 60e3).toISOString() }));
  const { ctx, page, errors } = await profilePage({ n: 200, setup: ruled({ messages: talk(many) }) });
  await openChat(page);
  await page.waitForSelector('#chatText');
  assert.equal(await page.isVisible('#chatNew'), false);
  await page.evaluate(() => { document.getElementById('chatList').scrollTop = 0; });
  await page.waitForTimeout(100);
  await page.evaluate(r => window.__live.onInsert(r), liveRow({ id: 990, body: 'mira esto' }));
  await page.waitForSelector('#chatNew:visible');
  assert.match(await page.textContent('#chatNew'), /1 mensaje nuevo/);
  assert.equal(await atBottom(page), false, 'no se mueve lo que estás leyendo');
  await page.click('#chatNew');
  await page.waitForFunction(() => { const l = document.getElementById('chatList'); return l.scrollHeight - l.scrollTop - l.clientHeight < 2; });
  await page.waitForSelector('#chatNew', { state: 'hidden' });
  // Estando abajo, lo nuevo se ve sin botón
  await page.evaluate(r => window.__live.onInsert(r), liveRow({ id: 991, body: 'y esto' }));
  await page.waitForSelector('#chatList [data-msg="991"]');
  await page.waitForTimeout(100);
  assert.equal(await page.isVisible('#chatNew'), false);
  assert.ok(await atBottom(page));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: an empty chat offers a few ways to say hello, which only fill the box', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: ruled() });
  await openChat(page);
  await page.waitForSelector('#chatList [data-starter]');
  const starters = await page.locator('#chatList [data-starter]').allTextContents();
  assert.ok(starters.length >= 3);
  await page.click('#chatList [data-starter]:has-text("¿Jugamos luego?")');
  assert.equal(await page.inputValue('#chatText'), '¿Jugamos luego?');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'chatText');
  assert.equal(rpcBodies(fake, 'send_message').length, 0, 'no se envía solo');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: the character count only shows when getting near the limit', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: ruled() });
  await openChat(page);
  await page.fill('#chatText', 'hola');
  assert.equal(await page.isVisible('#chatCount'), false);
  await page.fill('#chatText', 'a'.repeat(420));
  assert.equal(await page.isVisible('#chatCount'), true);
  assert.equal(await page.textContent('#chatCount'), '420/500');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('chat: older messages load 50 at a time', async () => {
  const messages = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, with: 'u2', mine: i % 2 === 0, kind: 'text', body: `mensaje ${i + 1}`, game_id: null, at: '2026-12-11T10:00:00Z' }));
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: ruled({ messages }) });
  await openChat(page);
  await page.waitForSelector('#chatMore');
  assert.equal(await page.locator('#chatList .msg').count(), 50);
  await page.click('#chatMore');
  await page.waitForFunction(() => document.querySelectorAll('#chatList .msg').length === 60);
  assert.deepEqual(rpcBodies(fake, 'conversation').at(-1), { p_user: 'u2', p_before: 11 });
  assert.equal(await page.locator('#chatMore').count(), 0, 'no hay más');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('report: a message, with a reason and a note; without a reason nothing is sent', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: ruled({ messages: [{ id: 1, with: 'u2', mine: false, kind: 'text', body: 'eres un ******', game_id: null, at: '2026-12-11T10:00:00Z' }] }) });
  await openChat(page);
  await page.click('#chatList [data-msg="1"] .msg__more');
  await page.click('#chatList [data-msg="1"] [data-report]');
  await page.waitForSelector('#reportDlg[open]');
  assert.match(await page.textContent('#reportWhat'), /eres un \*{6}/);
  await page.click('#reportForm button[type="submit"]');
  await page.waitForFunction(() => /Elige un motivo/.test(document.querySelector('#reportForm [role="status"]').textContent));
  assert.equal(rpcBodies(fake, 'report_message').length, 0);
  await page.check('#reportForm input[value="acoso"]');
  await page.fill('#reportNote', 'me insulta');
  assert.equal(await page.textContent('#reportCount'), '10/200');
  await page.click('#reportForm button[type="submit"]');
  await page.waitForFunction(() => !document.querySelector('#reportDlg').open);
  assert.deepEqual(rpcBodies(fake, 'report_message').at(-1), { p_message: 1, p_reason: 'acoso', p_note: 'me insulta' });
  assert.match(await page.textContent('#frSay'), /Denuncia enviada/);
  assert.equal(await page.evaluate(() => document.querySelector('#friendDlg').open), true, 'sigues en el chat');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('report: a friend\'s name, from their profile', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: withLeo() });
  await openLeo(page);
  await page.click('#frPanPerfil [data-report-name]');
  await page.waitForSelector('#reportDlg[open]');
  assert.match(await page.textContent('#reportWhat'), /Leo/);
  await page.check('#reportForm input[value="otro"]');
  await page.click('#reportForm button[type="submit"]');
  await page.waitForFunction(() => !document.querySelector('#reportDlg').open);
  assert.deepEqual(rpcBodies(fake, 'report_name').at(-1), { p_user: 'u2', p_reason: 'otro', p_note: null });
  assert.match(await page.textContent('#frSay'), /Denuncia enviada/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('notices: a decision shows in Tu cuenta and in the badge until «Entendido»', async () => {
  const notice = { id: 7, kind: 'decision', action: 'suspender7', reason: 'acoso', until: '2026-12-19T10:00:00Z', at: '2026-12-12T10:00:00Z' };
  const { fake, ctx, page, errors } = await profilePage({ setup: a => { a.friends.notices = [notice]; } });
  await page.waitForSelector('#userBadge:not([hidden])');
  assert.equal(await page.textContent('#userBadge'), '1');
  await page.waitForSelector('#acctNotices li');
  assert.match(await page.textContent('#acctNotices'), /suspendida hasta el 19 dic por insultos o acoso/);
  assert.equal(await page.getAttribute('#acctNotices a', 'href'), 'normas.html#reclamar');
  await page.click('#acctNotices [data-seen]');
  await page.waitForFunction(() => !document.querySelector('#acctNotices li'));
  assert.deepEqual(rpcBodies(fake, 'seen_notice').at(-1), { p_id: 7 });
  assert.equal(await page.isHidden('#userBadge'), true);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('moderation link: only moderators see it, with the number of reports waiting', async () => {
  const { ctx, page, errors } = await profilePage({ setup: a => { a.friends.mod = { moderator: true, needs_2fa: false, pending: 3 }; } });
  await page.waitForSelector('#modLink:not([hidden])');
  assert.equal(await page.getAttribute('#modLink', 'href'), 'moderacion.html');
  assert.match(await page.getAttribute('#modLink', 'aria-label'), /3 denuncias/);
  await page.click('#tabSeguridad');
  await page.click('#acctOut');
  await page.waitForSelector('#acctEmail:not([hidden])');
  assert.equal(await page.isHidden('#modLink'), true, 'al salir desaparece');
  assert.deepEqual(errors, []);
  const guest = await accountPage();
  assert.equal(await guest.page.isHidden('#modLink'), true);
  await guest.ctx.close();
  await ctx.close();
});

for (const [what, open, button, fn] of [['remove', '#frRemoveBox summary', '[data-remove]', 'remove_friend'], ['block', '#frBlockBox summary', '[data-block-friend]', 'block_user']]) {
  test(`friends: ${what} from the friend window`, async () => {
    const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: withLeo() });
    await openLeo(page);
    await page.click(open);
    await page.click(`#friendBody ${button}`);
    await page.waitForFunction(() => !document.querySelector('#friendDlg').open);
    assert.deepEqual(rpcBodies(fake, fn).at(-1), { p_user: 'u2' });
    await page.waitForFunction(() => !document.querySelector('#frList [data-friend="u2"]'));
    assert.notEqual((await statusOf(page, '#panAmigos')).trim(), '');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('friends: signing out forgets the friend', async () => {
  const { ctx, page, errors } = await profilePage({ n: 200, setup: withLeo() });
  await openLeo(page);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#friendDlg').open);
  await page.click('#tabSeguridad');
  await page.click('#acctOut');
  await page.waitForSelector('#acctEmail:not([hidden])');
  assert.equal(await page.evaluate(() => document.querySelector('#friendDlg').open), false);
  assert.equal((await page.textContent('#friendBody')).trim(), '');
  assert.equal(await page.locator('#frList li').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Con «Tu cuenta» abierta tras entrar: se cierra y se abre la ficha de un juego
async function sheetFor(page, id = 5000) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#acctDlg').open);
  await page.click(`.tile[data-id="${id}"]`);
  await page.waitForSelector('#sheet[open] .ocase');
}

test('recommend: the sheet button sends the game to a friend', async () => {
  const { fake, ctx, page, errors } = await profilePage({ n: 200, setup: withLeo() });
  await page.waitForSelector('#frList [data-friend="u2"]', { state: 'attached' });
  await sheetFor(page);
  await page.click('#sheet [data-rec]');
  await page.waitForSelector('#recDlg[open] #recList [data-to="u2"]');
  assert.match(await page.textContent('#recTitle'), /Juego de prueba 0/);
  await page.click('#recList [data-to="u2"]');
  await page.waitForFunction(() => /Leo/.test(document.querySelector('#recDlg [role="status"]').textContent));
  assert.deepEqual(rpcBodies(fake, 'recommend_game').at(-1), { p_user: 'u2', p_game: 5000 });
  assert.match(await page.textContent('#recList [data-to="u2"]'), /Enviado/);
  assert.equal(await page.isDisabled('#recList [data-to="u2"]'), true, 'no se manda dos veces sin querer');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#recDlg').open);
  assert.equal(await page.evaluate(() => document.querySelector('#sheet').open), true, 'la ficha sigue abierta');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('recommend: a guest sees no «Recomendar» button', async () => {
  const { ctx, page } = await accountPage();
  await sheetFor(page);
  assert.equal(await page.locator('#sheet [data-rec]').count(), 0);
  await ctx.close();
});

test('recommend: with no friends, offers to add some', async () => {
  const { ctx, page, errors } = await profilePage();
  await sheetFor(page);
  await page.click('#sheet [data-rec]');
  await page.waitForSelector('#recDlg[open]');
  assert.match(await page.textContent('#recList'), /Todavía no tienes amigos/);
  await page.click('#recList [data-add-friends]');
  await page.waitForSelector('#acctDlg[open] #panAmigos:not([hidden])');
  assert.equal(await page.getAttribute('#tabAmigos', 'aria-selected'), 'true');
  assert.equal(await page.evaluate(() => document.querySelector('#recDlg').open), false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('shop: buying needs enough coins; a bought piece can be worn', async () => {
  const { fake, ctx, page, errors } = await profilePage({ coins: 7 });
  await page.click('#tabTienda');
  const card = '#shopList [data-item="m-colmillo"]';
  await page.click(`${card} [data-buy]`);
  await page.waitForFunction(() => /Te faltan/.test(document.querySelector('#panTienda [role="status"]').textContent));
  assert.equal(rpcBodies(fake, 'buy_item').length, 0, 'no se intenta comprar sin monedas');
  // Con monedas: pide confirmación y compra
  fake.account.profile.coins = 500;
  await page.click('#tabSeguridad');
  await page.click('#acctOut');
  await page.waitForSelector('#acctEmail:not([hidden])');
  await page.click('#acctEmail button[type="submit"]');
  await page.fill('#acctCode input', '123456');
  await page.click('#acctCode button[type="submit"]');
  await page.waitForFunction(() => document.querySelector('#coinsN').textContent === '500');
  await page.click('#tabTienda');
  await page.click(`${card} [data-try]`);
  assert.ok((await page.innerHTML('#shopPreview')).includes('M53 71.5'), 'se prueba el colmillo');
  await page.click(`${card} [data-buy]`);
  await page.click(`${card} [data-yes]`);
  await page.waitForFunction(() => document.querySelector('#coinsN').textContent === '460');
  assert.deepEqual(rpcBodies(fake, 'buy_item'), [{ p_item: 'm-colmillo' }]);
  assert.equal(await page.locator(card).count(), 0, 'lo comprado ya no está a la venta');
  // En Avatar ya no tiene candado y se puede guardar puesto
  await page.click('#tabAvatar');
  await page.click('#avSlots [data-slot="mouth"]');
  const piece = '#avGrid [data-piece="m-colmillo"]';
  assert.equal(await page.locator(`${piece} .av__lock`).count(), 0);
  await page.click(piece);
  await page.click('#avSave');
  await page.waitForFunction(() => /Guardado/.test(document.querySelector('#panAvatar [role="status"]').textContent));
  assert.equal(rpcBodies(fake, 'update_profile').at(-1).p_avatar.mouth, 'm-colmillo');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('avatar: a locked piece opens the shop with it on show', async () => {
  const { ctx, page, errors } = await profilePage();
  await page.click('#tabAvatar');
  await page.click('#avSlots [data-slot="extra"]');
  await page.click('#avGrid [data-piece="x-corona"]');
  assert.equal(await page.getAttribute('#tabTienda', 'aria-selected'), 'true');
  assert.ok((await page.innerHTML('#shopPreview')).includes('#FFC42E'), 'se ve la corona');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: sends the anti-bot token with the email request, a fresh one each time', async () => {
  const { fake, ctx, page, asked } = await accountPage({ turnstile: 'ok' });
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForSelector('#acctCode:not([hidden])');
  const otps = () => fake.writes.filter(w => w.path === '/auth/v1/otp');
  assert.equal(otps()[0].body.gotrue_meta_security.captcha_token, 'tok-1');
  assert.ok(asked.some(u => u.includes('render=explicit')));
  assert.equal((await page.evaluate(() => window.__tsOpts)).language, 'es');
  await page.click('#acctBack');
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForSelector('#acctCode:not([hidden])');
  assert.equal(otps()[1].body.gotrue_meta_security.captcha_token, 'tok-2');
  await ctx.close();
});

test('account: if the anti-bot check cannot load, it says why and the form still works', async () => {
  const { fake, ctx, page } = await accountPage({ turnstile: 'fail' });
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForFunction(() => /bloqueador de anuncios/.test(document.querySelector('#acctEmail [role="status"]').textContent));
  assert.equal(fake.writes.filter(w => w.path === '/auth/v1/otp').length, 0);
  assert.equal(await page.isDisabled('#acctEmail button[type="submit"]'), false);
  await ctx.close();
});

test('account: on an address Cloudflare does not allow, it says which address to use', async () => {
  const { fake, ctx, page } = await accountPage({ turnstile: 'domain' });
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForFunction(() => /click-psi-eight\.vercel\.app/.test(document.querySelector('#acctEmail [role="status"]').textContent));
  assert.equal(fake.writes.filter(w => w.path === '/auth/v1/otp').length, 0);
  await ctx.close();
});

test('account: without an anti-bot key nothing is loaded from Cloudflare', async () => {
  const { fake, ctx, page, asked } = await accountPage({ key: '' });
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForSelector('#acctCode:not([hidden])');
  assert.equal(asked.length, 0);
  assert.equal(fake.writes.find(w => w.path === '/auth/v1/otp').body.gotrue_meta_security?.captcha_token ?? null, null);
  await ctx.close();
});

async function signedInPage({ factors = [] } = {}) {
  const fake = fakeSupabase(100);
  fake.account.factors = factors.map(f => ({ ...f }));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(ctx, { supabase: fake.handler });
  await ctx.addInitScript(() => localStorage.setItem('click.booted', 'true'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(ORIGIN + '/#juegos');
  await page.waitForSelector('.tile[data-id="5000"]');
  await page.click('#userBtn');
  await page.fill('#acctEmail input[type="email"]', 'ana@example.com');
  await page.check('#acctAge');
  await page.check('#acctPrivacy');
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForSelector('#acctCode:not([hidden])');
  await page.fill('#acctCode input', '123456');
  await page.click('#acctCode button[type="submit"]');
  return { fake, ctx, page, errors };
}
const VERIFIED = [{ id: 'f1', factor_type: 'totp', friendly_name: 'CLICK!', status: 'verified' }];

test('account: turn on two-step verification with an authenticator app', async () => {
  const { fake, ctx, page, errors } = await signedInPage();
  await page.waitForSelector('#acctIn:not([hidden])');
  assert.match(await page.textContent('#acctMfaState'), /desactivada/i);
  assert.match(await page.textContent('#acctIn'), /pierdes el móvil/);
  await page.click('#tabSeguridad');
  await page.click('#acctMfaOn');
  await page.waitForSelector('#acctEnroll:not([hidden])');
  assert.match(await page.getAttribute('#acctQr', 'src'), /^data:image\/svg\+xml/);
  assert.equal(await page.textContent('#acctSecret'), 'ABCDEF');
  await page.fill('#acctEnrollForm input', '111111');
  await page.click('#acctEnrollForm button[type="submit"]');
  await page.waitForFunction(() => /no vale/.test(document.querySelector('#acctEnrollForm [role="status"]').textContent));
  await page.fill('#acctEnrollForm input', '654321');
  await page.click('#acctEnrollForm button[type="submit"]');
  await page.waitForFunction(() => /activada/i.test(document.querySelector('#acctMfaState').textContent) && !/desactivada/i.test(document.querySelector('#acctMfaState').textContent));
  assert.equal(await page.isVisible('#acctEnroll'), false);
  assert.equal(fake.account.factors[0].status, 'verified');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: with two-step verification on, the app code is asked after the email code, also after reloading', async () => {
  const { fake, ctx, page, errors } = await signedInPage({ factors: VERIFIED });
  await page.waitForSelector('#acctMfa:not([hidden])');
  assert.equal(await page.isVisible('#acctIn'), false);
  assert.equal(fake.asked.some(a => a.startsWith('/rest/v1/user_games')), false, 'lists wait for the second step');
  // Cierra a medias y vuelve: se pide otra vez el código de la app
  await page.reload();
  await page.waitForSelector('.tile[data-id="5000"]');
  await page.click('#userBtn');
  await page.waitForSelector('#acctDlg[open] #acctMfa:not([hidden])');
  await page.fill('#acctMfa input', '222222');
  await page.click('#acctMfa button[type="submit"]');
  await page.waitForFunction(() => /no vale/.test(document.querySelector('#acctMfa [role="status"]').textContent));
  await page.fill('#acctMfa input', '654321');
  await page.click('#acctMfa button[type="submit"]');
  await page.waitForSelector('#acctIn:not([hidden])');
  await page.waitForFunction(() => /activada/i.test(document.querySelector('#acctMfaState').textContent));
  assert.ok(fake.asked.some(a => a.startsWith('/rest/v1/user_games')), 'lists load after the second step');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: turn two-step verification off, and sign out on every device', async () => {
  const { fake, ctx, page, errors } = await signedInPage({ factors: VERIFIED });
  await page.waitForSelector('#acctMfa:not([hidden])');
  await page.fill('#acctMfa input', '654321');
  await page.click('#acctMfa button[type="submit"]');
  await page.waitForSelector('#acctIn:not([hidden])');
  await page.click('#tabSeguridad');
  await page.click('#acctMfaOffBox summary');
  await page.click('#acctMfaOff');
  await page.waitForFunction(() => /desactivada/i.test(document.querySelector('#acctMfaState').textContent));
  assert.ok(fake.writes.some(w => w.method === 'DELETE' && w.path === '/auth/v1/factors/f1'));
  await page.click('#acctOutAll');
  await page.waitForSelector('#acctEmail:not([hidden])');
  assert.match(await page.textContent('#acctEmail [role="status"]'), /todos tus dispositivos/);
  assert.ok(fake.writes.some(w => w.path === '/auth/v1/logout' && /scope=global/.test(w.search)));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('csp: no page has anything blocked by the security policy, and the theme is set before painting', async () => {
  for (const path of ['/', '/normas.html', '/privacidad.html', '/moderacion.html']) {
    const ctx = await browser.newContext({ colorScheme: 'dark' });
    await serve(ctx, {});
    await ctx.addInitScript(() => {
      window.__csp = [];
      document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    const page = await ctx.newPage();
    const refused = [];
    page.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) refused.push(m.text()); });
    await page.goto(`${ORIGIN}${path}`);
    await page.waitForLoadState('load');
    assert.deepEqual(await page.evaluate(() => window.__csp), [], path);
    assert.deepEqual(refused, [], path);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', `${path}: tema oscuro desde el principio`);
    await ctx.close();
  }
});

const SECOND = { id: 'f2', factor_type: 'totp', friendly_name: 'CLICK! 2', status: 'verified', created_at: '2026-12-10T10:00:00Z' };

test('account: add a second device, and the code of either one lets you in', async () => {
  const { fake, ctx, page, errors } = await signedInPage({ factors: VERIFIED });
  fake.account.codes = { f2: '777777' };
  await page.waitForSelector('#acctMfa:not([hidden])');
  await page.fill('#acctMfa input', '654321');
  await page.click('#acctMfa button[type="submit"]');
  await page.waitForSelector('#acctIn:not([hidden])');
  await page.click('#tabSeguridad');
  await page.waitForSelector('#acctMfaList li');
  assert.equal(await page.locator('#acctMfaList li').count(), 1);
  assert.equal(await page.locator('#acctMfaList button').count(), 0, 'con un solo aparato no se quita: se desactiva');
  await page.click('#acctMfaAdd');
  await page.waitForSelector('#acctEnroll:not([hidden])');
  await page.fill('#acctEnrollForm input', '777777');
  await page.click('#acctEnrollForm button[type="submit"]');
  await page.waitForFunction(() => document.querySelectorAll('#acctMfaList li').length === 2);
  assert.match(await page.textContent('#acctIn'), /Aparato añadido/);
  assert.equal(fake.account.factors.length, 2);
  assert.ok(fake.account.factors.every(f => f.status === 'verified'));
  assert.notEqual(fake.account.factors[1].friendly_name, fake.account.factors[0].friendly_name);
  // Al volver a entrar vale el código del segundo aparato, sin elegir nada
  await page.click('#acctOut');
  await page.waitForSelector('#acctEmail:not([hidden])');
  await page.click('#acctEmail button[type="submit"]');
  await page.fill('#acctCode input', '123456');
  await page.click('#acctCode button[type="submit"]');
  await page.waitForSelector('#acctMfa:not([hidden])');
  await page.fill('#acctMfa input', '777777');
  await page.click('#acctMfa button[type="submit"]');
  await page.waitForSelector('#acctIn:not([hidden])');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: with two devices, a wrong code still says it is wrong', async () => {
  const { ctx, page } = await signedInPage({ factors: [...VERIFIED, SECOND] });
  await page.waitForSelector('#acctMfa:not([hidden])');
  await page.fill('#acctMfa input', '222222');
  await page.click('#acctMfa button[type="submit"]');
  await page.waitForFunction(() => /no vale/.test(document.querySelector('#acctMfa [role="status"]').textContent));
  assert.equal(await page.isVisible('#acctIn'), false);
  await ctx.close();
});

test('account: remove one of two devices and keep the other', async () => {
  const { fake, ctx, page, errors } = await signedInPage({ factors: [...VERIFIED, SECOND] });
  await page.waitForSelector('#acctMfa:not([hidden])');
  await page.fill('#acctMfa input', '654321');
  await page.click('#acctMfa button[type="submit"]');
  await page.waitForSelector('#acctIn:not([hidden])');
  await page.click('#tabSeguridad');
  await page.waitForFunction(() => document.querySelectorAll('#acctMfaList li').length === 2);
  assert.match(await page.textContent('#acctMfaList'), /10\/12\/2026/);
  await page.locator('#acctMfaList li').nth(1).locator('button').click();
  await page.waitForFunction(() => document.querySelectorAll('#acctMfaList li').length === 1);
  assert.ok(fake.writes.some(w => w.method === 'DELETE' && w.path === '/auth/v1/factors/f2'));
  assert.match(await page.textContent('#acctMfaState'), /activada/i);
  assert.doesNotMatch(await page.textContent('#acctMfaState'), /desactivada/i);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: the link in the email brings you back signed in, and a stale link says so', async () => {
  const fake = fakeSupabase(100);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(ctx, { supabase: fake.handler });
  await ctx.addInitScript(() => localStorage.setItem('click.booted', 'true'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(ORIGIN + '/#juegos');
  await page.click('#userBtn');
  await page.fill('#acctEmail input[type="email"]', 'ana@example.com');
  await page.check('#acctAge');
  await page.check('#acctPrivacy');
  await page.click('#acctEmail button[type="submit"]');
  await page.waitForSelector('#acctCode:not([hidden])');
  const otp = fake.writes.find(w => w.path === '/auth/v1/otp');
  assert.ok(otp.body.code_challenge, 'asks for a PKCE link');
  // El correo trae un enlace de vuelta a la web
  await page.goto(ORIGIN + '/?code=abc#juegos');
  await page.waitForSelector('#acctDlg[open] #acctIn:not([hidden])');
  assert.match(await page.textContent('#acctWho'), /ana@example\.com/);
  assert.equal(new URL(page.url()).search, '', 'the code is taken out of the address');
  assert.match(page.url(), /#juegos$/);
  // Un enlace caducado se explica
  await page.goto(ORIGIN + '/?error=access_denied&error_description=Email+link+is+invalid+or+has+expired#juegos');
  await page.waitForFunction(() => /caducado/.test(document.querySelector('#acctDlg[open] #acctEmail [role="status"]')?.textContent ?? ''));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('each game has its own link: opening it shows the address, the link opens the game, closing goes back', async () => {
  const fake = fakeSupabase(100);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(ctx, { supabase: fake.handler });
  // http://click.test no es un origen seguro y no tiene portapapeles: uno que apunta lo copiado
  await ctx.addInitScript(() => {
    if (location.protocol === 'about:') return;
    localStorage.setItem('click.booted', 'true');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.__copied = t; } } });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(ORIGIN + '/#juegos');
  await page.click('.tile[data-id="5000"]');
  await page.waitForSelector('#sheet[open] .ocase');
  assert.match(page.url(), /#juego\/5000-juego-de-prueba-0$/);
  assert.match(await page.title(), /^Juego de prueba 0/);
  await page.click('#sheet .sheet__link');
  await page.waitForFunction(() => window.__copied);
  assert.equal(await page.evaluate(() => window.__copied), `${ORIGIN}/juego/5000-juego-de-prueba-0`);
  await page.waitForFunction(() => /copiado/i.test(document.querySelector('#sheet .sheet__link').getAttribute('aria-label')));
  await page.keyboard.press('Escape');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  assert.match(page.url(), /#juegos$/);
  assert.doesNotMatch(await page.title(), /Juego de prueba/);
  // Un enlace abre directamente ese juego, aunque no esté entre los cargados
  await page.goto(ORIGIN + '/#juego/5099-juego-de-prueba-99');
  await page.waitForSelector('#sheet[open] .ocase');
  assert.equal(await page.textContent('#sheetTitle'), 'Juego de prueba 99');
  assert.equal(await page.evaluate(() => document.body.dataset.view), 'catalog');
  // Un enlace a un juego que no existe deja el catálogo abierto sin errores
  await page.goto(ORIGIN + '/#juego/1');
  await page.waitForSelector('#sheet', { state: 'hidden' });
  await page.waitForFunction(() => location.hash === '#juegos');
  // Y al cargar la web de cero con ese enlace, igual
  await page.goto('about:blank');
  await page.goto(ORIGIN + '/#juego/1');
  await page.waitForSelector('.tile');
  await page.waitForFunction(() => location.hash === '#juegos', null, { timeout: 5000 });
  assert.equal(await page.isVisible('#sheet'), false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

// ---------- Página de moderación ----------
const MSG_REPORT = () => ({
  id: 41, kind: 'message', reason: 'acoso', note: 'me insulta siempre', created_at: '2026-12-12T09:00:00Z',
  snapshot: {
    message: { id: 9, from: 'u2', body: 'eres un ******', kind: 'text', game_id: null, at: '2026-12-12T08:59:00Z' },
    context: [
      { id: 8, mine_reporter: true, body: 'hola, ¿jugamos?', kind: 'text', game_id: null, deleted: false, at: '2026-12-12T08:58:00Z' },
      { id: 10, mine_reporter: false, body: null, kind: 'game', game_id: 5003, deleted: false, at: '2026-12-12T09:00:00Z' },
    ],
    target: { name: 'Leo', code: 'CK-22222222' },
  },
  target: { id: 'u2', name: 'Leo', code: 'CK-22222222', avatar: {}, suspended_until: null },
  history: [{ action: 'avisar', reason: 'acoso', at: '2026-12-01T10:00:00Z' }],
  others: 2,
});
const NAME_REPORT = () => ({
  id: 42, kind: 'name', reason: 'otro', note: null, created_at: '2026-12-12T09:30:00Z',
  snapshot: { target: { name: 'Pepe Feo', code: 'CK-33333333' } },
  target: { id: 'u3', name: 'Pepe Feo', code: 'CK-33333333', avatar: {}, suspended_until: '2026-12-19T09:00:00Z' },
  history: [], others: 0,
});
const MODERATOR = a => { a.friends.mod = { moderator: true, needs_2fa: false, pending: 2 }; a.modQueue = [MSG_REPORT(), NAME_REPORT()]; };
async function modPage(setup) {
  const r = await profilePage({ setup });
  await r.page.goto(ORIGIN + '/moderacion.html');
  return r;
}

test('moderation: a guest is told to sign in', async () => {
  const fake = fakeSupabase(10);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(ctx, { supabase: fake.handler });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(ORIGIN + '/moderacion.html');
  await page.waitForFunction(() => /Entra en tu cuenta/.test(document.querySelector('#modState').textContent));
  assert.equal(await page.getAttribute('#modState a', 'href'), './');
  assert.equal(rpcBodies(fake, 'mod_queue').length, 0);
  assert.equal(await page.locator('#modQueue article').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('moderation: someone who does not moderate is told so', async () => {
  const { fake, ctx, page, errors } = await modPage();
  await page.waitForFunction(() => /solo para moderación/.test(document.querySelector('#modState').textContent));
  assert.equal(rpcBodies(fake, 'mod_queue').length, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('moderation: a moderator without aal2 is told to turn on 2FA', async () => {
  const { fake, ctx, page, errors } = await modPage(a => { MODERATOR(a); a.friends.mod.needs_2fa = true; });
  await page.waitForFunction(() => /Activa la verificación en dos pasos/.test(document.querySelector('#modState').textContent));
  assert.equal(rpcBodies(fake, 'mod_queue').length, 0);
  assert.equal(await page.locator('#modQueue article').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('moderation: the queue shows context; resolving one sends mod_resolve and removes it', async () => {
  const { fake, ctx, page, errors } = await modPage(MODERATOR);
  await page.waitForSelector('#modQueue article[data-report="41"]');
  assert.equal(await page.locator('#modQueue article[data-report]').count(), 2);
  assert.match(await page.textContent('#modCount'), /2 denuncias/);
  const a = page.locator('article[data-report="41"]');
  const text = await a.textContent();
  assert.match(text, /Insultos o acoso/);
  assert.match(text, /me insulta siempre/);
  assert.match(text, /Leo/);
  assert.match(text, /CK-22222222/);
  assert.match(text, /2 denuncias más de esta persona/);
  assert.match(text, /Aviso/, 'el historial');
  // El mensaje denunciado, marcado y en su sitio entre los de antes y después
  const lines = await a.locator('.mod__ctx li').allTextContents();
  assert.equal(lines.length, 3);
  assert.match(lines[0], /hola, ¿jugamos\?/);
  assert.match(lines[1], /eres un \*{6}/);
  await page.waitForFunction(() => /Juego de prueba 3/.test(document.querySelector('article[data-report="41"] .mod__ctx').textContent));
  assert.match((await a.locator('.mod__ctx li').allTextContents())[2], /Recomienda «Juego de prueba 3»/);
  assert.match(await a.locator('.mod__ctx a').getAttribute('href'), /^\.\/#juego\/5003-juego-de-prueba-3$/);
  assert.equal(await a.locator('.mod__ctx li.is-reported').count(), 1);
  assert.match(await a.locator('.mod__ctx li.is-reported').textContent(), /eres un/);
  // Sin elegir qué hacer no se manda nada
  await a.locator('button[type="submit"]').click();
  await page.waitForFunction(() => /Elige qué hacer/.test(document.querySelector('article[data-report="41"] [role="status"]').textContent));
  assert.equal(rpcBodies(fake, 'mod_resolve').length, 0);
  // Borrar el mensaje no tiene sentido en una denuncia de nombre
  assert.equal(await page.locator('article[data-report="42"] select[name="action"] option[value="borrar"]').count(), 0);
  assert.equal(await page.inputValue('article[data-report="42"] select[name="reason"]'), 'nombre');
  assert.equal(await a.locator('select[name="reason"]').inputValue(), 'acoso');
  await a.locator('select[name="action"]').selectOption('borrar');
  await a.locator('button[type="submit"]').click();
  await page.waitForSelector('article[data-report="41"]', { state: 'detached' });
  assert.deepEqual(rpcBodies(fake, 'mod_resolve').at(-1), { p_report: 41, p_action: 'borrar', p_reason: 'acoso' });
  assert.match(await page.textContent('#modCount'), /1 denuncia\b/);
  // Suspender para siempre pide confirmación
  const b = page.locator('article[data-report="42"]');
  await b.locator('select[name="action"]').selectOption('suspender');
  await b.locator('button[type="submit"]').click();
  await b.locator('[data-confirm]').waitFor();
  assert.match(await b.textContent(), /¿Seguro\?/);
  assert.equal(rpcBodies(fake, 'mod_resolve').length, 1);
  await b.locator('[data-confirm]').click();
  await page.waitForSelector('article[data-report="42"]', { state: 'detached' });
  assert.deepEqual(rpcBodies(fake, 'mod_resolve').at(-1), { p_report: 42, p_action: 'suspender', p_reason: 'nombre' });
  await page.waitForFunction(() => /No hay denuncias/.test(document.querySelector('#modCount').textContent));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('moderation: the moderator sees the errors the site had this week', async () => {
  const { ctx, page, errors } = await modPage(a => {
    MODERATOR(a);
    a.modErrors = [
      { day: '2026-12-14', page: '/', message: 'TypeError: x is undefined (app.js:10)', count: 3, last_at: '2026-12-14T10:20:00Z' },
      { day: '2026-12-13', page: '/moderacion.html', message: 'Promesa: Error: <b>raro</b>', count: 1, last_at: '2026-12-13T08:00:00Z' },
    ];
  });
  await page.waitForSelector('#modErrors:not([hidden]) li');
  const items = await page.locator('#modErrors li').allTextContents();
  assert.equal(items.length, 2);
  assert.match(items[0], /TypeError: x is undefined \(app\.js:10\)/);
  assert.match(items[0], /3 veces/);
  assert.match(items[0], /14 dic/);
  assert.match(items[1], /\/moderacion\.html/);
  assert.match(items[1], /1 vez\b/);
  assert.equal(await page.locator('#modErrors li b:text("raro")').count(), 0, 'el mensaje se muestra como texto, no como HTML');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('moderation: the team shows who moderates and adds someone by friend code', async () => {
  const { fake, ctx, page, errors } = await modPage(MODERATOR);
  await page.waitForSelector('#modTeam:not([hidden]) li');
  const me = page.locator('#modTeamList li').first();
  assert.match(await me.textContent(), /Ana/);
  assert.match(await me.textContent(), /\(tú\)/);
  assert.equal(await me.locator('[data-remove]').count(), 0, 'nadie se quita a sí mismo');
  // Un código mal escrito no llega al servidor
  await page.fill('#modTeamAdd input[name="code"]', 'hola');
  await page.click('#modTeamAdd button[type="submit"]');
  await page.waitForFunction(() => /CK- y 8 cifras/.test(document.querySelector('#modTeamSay').textContent));
  assert.equal(rpcBodies(fake, 'mod_add').length, 0);
  // Uno que no existe lo dice el servidor
  await page.fill('#modTeamAdd input[name="code"]', 'CK-00000000');
  await page.click('#modTeamAdd button[type="submit"]');
  await page.waitForFunction(() => /No hay nadie con ese código/.test(document.querySelector('#modTeamSay').textContent));
  // Uno bueno, escrito de cualquier forma
  await page.fill('#modTeamAdd input[name="code"]', 'ck 6666 6666');
  await page.click('#modTeamAdd button[type="submit"]');
  await page.waitForFunction(() => document.querySelectorAll('#modTeamList li').length === 2);
  assert.deepEqual(rpcBodies(fake, 'mod_add').at(-1), { p_code: 'CK-66666666' });
  const added = page.locator('#modTeamList li').nth(1);
  assert.match(await added.textContent(), /Nuevo/);
  assert.match(await added.textContent(), /no puede moderar hasta que active la verificación en dos pasos/);
  assert.match(await page.textContent('#modTeamSay'), /Nuevo ya está en el equipo/);
  assert.equal(await page.inputValue('#modTeamAdd input[name="code"]'), '');
  assert.deepEqual(errors.filter(e => !/status of 400/.test(e)), []);
  await ctx.close();
});

test('moderation: removing someone from the team asks first', async () => {
  const { fake, ctx, page, errors } = await modPage(a => {
    MODERATOR(a);
    a.modTeam.push({ id: 'u6', name: 'Nuevo', code: 'CK-66666666', avatar: {}, me: false, two_step: true });
  });
  await page.waitForSelector('#modTeamList li [data-remove]');
  await page.click('#modTeamList li [data-remove]');
  await page.waitForSelector('#modTeamList [data-remove-yes]');
  assert.match(await page.textContent('#modTeamList'), /¿Quitar a Nuevo del equipo\?/);
  assert.equal(rpcBodies(fake, 'mod_remove').length, 0);
  await page.click('#modTeamList [data-remove-no]');
  await page.waitForSelector('#modTeamList [data-remove-yes]', { state: 'detached' });
  await page.click('#modTeamList li [data-remove]');
  await page.click('#modTeamList [data-remove-yes]');
  await page.waitForFunction(() => document.querySelectorAll('#modTeamList li').length === 1);
  assert.deepEqual(rpcBodies(fake, 'mod_remove'), [{ p_user: 'u6' }]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('moderation: with no errors this week it says so', async () => {
  const { ctx, page, errors } = await modPage(MODERATOR);
  await page.waitForSelector('#modErrors:not([hidden])');
  assert.match(await page.textContent('#modErrors'), /Ningún error/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('errors: an error in the page is sent with its page, without the address details', async () => {
  const fake = fakeSupabase(10);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await serve(ctx, { supabase: fake.handler });
  await ctx.addInitScript(() => localStorage.setItem('click.booted', 'true'));
  const page = await ctx.newPage();
  await page.goto(ORIGIN + '/?a=1#juegos');
  await page.waitForSelector('.tile[data-id="5000"]');
  await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught TypeError: prueba', filename: location.origin + '/js/app.js', lineno: 7 })));
  for (let i = 0; i < 50 && !rpcBodies(fake, 'log_client_error').length; i++) await page.waitForTimeout(50);
  assert.deepEqual(rpcBodies(fake, 'log_client_error'), [{ p_page: '/', p_message: 'TypeError: prueba (app.js:7)' }]);
  await ctx.close();
});

test('moderation: lift a suspension', async () => {
  const { fake, ctx, page, errors } = await modPage(MODERATOR);
  await page.waitForSelector('article[data-report="42"]');
  assert.equal(await page.locator('article[data-report="41"] [data-lift]').count(), 0, 'Leo no está suspendido');
  const b = page.locator('article[data-report="42"]');
  assert.match(await b.textContent(), /Suspendido hasta el 19 dic/);
  await b.locator('[data-lift]').click();
  await page.waitForFunction(() => !document.querySelector('article[data-report="42"] [data-lift]'));
  assert.deepEqual(rpcBodies(fake, 'mod_lift').at(-1), { p_user: 'u3', p_reason: 'revision' });
  assert.doesNotMatch(await b.textContent(), /Suspendido hasta/);
  assert.match(await b.textContent(), /Suspensión levantada/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('moderation: deciding a report also clears the other reports of the same message', async () => {
  const { fake, ctx, page, errors } = await modPage(a => { MODERATOR(a); a.modQueue.push({ ...MSG_REPORT(), id: 43, note: null }); });
  await page.waitForSelector('article[data-report="43"]');
  const a = page.locator('article[data-report="41"]');
  await a.locator('select[name="action"]').selectOption('avisar');
  await a.locator('button[type="submit"]').click();
  await page.waitForSelector('article[data-report="41"]', { state: 'detached' });
  await page.waitForSelector('article[data-report="43"]', { state: 'detached' });
  assert.equal(await page.locator('#modQueue article').count(), 1);
  assert.match(await page.textContent('#modCount'), /1 denuncia\b/);
  assert.equal(rpcBodies(fake, 'mod_resolve').length, 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('friends: the badge catches up as soon as you come back to the page', async () => {
  const { fake, ctx, page, errors } = await profilePage();
  await page.keyboard.press('Escape');
  await page.waitForSelector('#acctDlg', { state: 'hidden' });
  assert.equal(await page.isHidden('#userBadge'), true);
  // Mientras estabas en otra pestaña te llegó una solicitud
  fake.account.friends.incoming = [{ id: 31, user: 'u2', name: 'Leo', avatar: {}, code: 'CK-22222222' }];
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('#userBadge:not([hidden])');
  assert.equal(await page.textContent('#userBadge'), '1');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: «Descargar mis datos» saves a file with everything the account holds', async () => {
  const { fake, ctx, page, errors } = await profilePage();
  fake.account.export = { generated_at: '2026-12-14T10:00:00Z', account: { email: 'ana@example.com' }, lists: [{ game_id: 5000 }] };
  await page.click('#tabSeguridad');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#acctExport')]);
  assert.match(download.suggestedFilename(), /^click-mis-datos-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(readFileSync(await download.path(), 'utf8'));
  assert.equal(data.account.email, 'ana@example.com');
  assert.deepEqual(data.lists, [{ game_id: 5000 }]);
  assert.ok(fake.writes.some(w => w.path === '/rest/v1/rpc/export_my_data'));
  await page.waitForFunction(() => /descargado/i.test(document.querySelector('#acctData [role="status"]')?.textContent ?? ''));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('account: if the data cannot be downloaded, it says so', async () => {
  const { fake, ctx, page } = await profilePage();
  fake.account.export = 'falla';
  await page.click('#tabSeguridad');
  await page.click('#acctExport');
  await page.waitForFunction(() => /No se pudieron descargar/.test(document.querySelector('#acctData [role="status"]')?.textContent ?? ''));
  assert.equal(await page.isDisabled('#acctExport'), false);
  await ctx.close();
});

test('account: on a phone the security buttons fit their text with room to spare', async () => {
  const { ctx, page, errors } = await profilePage();
  await page.setViewportSize({ width: 375, height: 800 });
  await page.click('#tabSeguridad');
  await page.waitForSelector('#acctMfaOn', { state: 'visible' });
  const tight = await page.evaluate(() => [...document.querySelectorAll('#panSeguridad .btn')]
    .filter(b => b.offsetParent)
    .map(b => {
      const r = document.createRange();
      r.selectNodeContents(b);
      const text = r.getBoundingClientRect(), box = b.getBoundingClientRect();
      return { label: b.textContent.trim(), room: Math.round(box.height - text.height), over: Math.round(text.width - box.width) };
    })
    .filter(x => x.room < 16 || x.over > 0));
  assert.deepEqual(tight, [], 'ningún botón con el texto apretado o fuera');
  assert.deepEqual(errors, []);
  await ctx.close();
});
