import { filterGames } from './search.js';
import { createCatalog, coverSrc, artSrc } from './catalog.js';
import { SUPABASE_URL, SUPABASE_KEY, TURNSTILE_SITE_KEY } from './config.js';
import { gameHash, gamePath } from './links.js';
import { initAccount } from './account-ui.js';
import { coverHTML, caseHTML, cardHTML, esc } from './cover.js';
import { initBackdrop } from './backdrop.js';
import { createWallet } from './wallet.js';
import { initCalendar } from './calendar.js';
import { LEGACY, localCover } from './legacy.js';
import { runBoot } from './boot.js';
import { initHome, pushRecent } from './home.js';
import { motionOn, enterPage, enterTiles, initTilt, moveInk, moveThumb, countUp, enterSheet, openCase, swapCard, closeWindow, switchView, burst, bump, pop, rise, win, themeReveal } from './motion.js';

const $ = id => document.getElementById(id);
const reduced = () => !motionOn();

const ICONS = {
  fav: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .7-4.4 4.1 1.2 5.9L12 16.5l-5.4 2.9 1.2-5.9L3.4 9.4l6-.7z" fill="currentColor"/></svg>',
  own: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3.5" width="14" height="17" rx="3" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M9 8h6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  done: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  compare: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="7.5" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="13.5" y="5" width="7.5" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11.2 20.5 3.5l-7.7 17-2.4-6.9z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="m10.4 13.6 10.1-10.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const MARK_COLORS = { fav: '#D62839', own: '#2D2D30', done: '#0090A8' };

const ACTIONS = [
  { key: 'fav', on: 'En favoritos', off: 'Añadir a favoritos' },
  { key: 'own', on: 'Lo tengo', off: 'Marcar que lo tengo' },
  { key: 'done', on: 'Terminado', off: 'Marcar terminado' },
  { key: 'compare', on: 'En comparación', off: 'Comparar' },
];

const PAGE = 48;
// Enlace propio de cada juego: #juego/7346-the-legend-of-zelda-breath-of-the-wild (ver links.js)
const gameFromHash = h => h.match(/^#juego\/(\d+)/)?.[1] ?? null;
const num = n => n.toLocaleString('es-ES');
const platformText = g => (g.platforms?.length > 1 ? 'Switch y Switch 2' : g.platform === 'Switch 2' ? 'Switch 2' : 'Switch (también funciona en Switch 2)');

export function startApp({ store, sound, catalog: given }) {
  store.renameIds(LEGACY); // listas guardadas antes del catálogo completo
  const catalog = given ?? createCatalog({ url: SUPABASE_URL, key: SUPABASE_KEY, onMode: () => { $('offlineNote').hidden = false; } });
  const state = { q: '', platform: '', genre: '', players: 0, sort: 'popular', tab: 'all' };
  let current = [];      // juegos ya cargados en la rejilla
  let total = 0;         // juegos que cumplen los filtros, aunque aún no se hayan cargado
  let catalogTotal = 0;  // juegos de todo el catálogo
  let seq = 0;           // cada búsqueda nueva deja sin efecto las respuestas anteriores
  let loadingMore = false;
  let openId = null;
  let rolling = false;
  let shown = 0;       // cifra mostrada en «N juegos», para que cuente desde ahí
  let booted = false;  // hasta que termina la entrada, el render no anima
  let acct = null;     // «Tu cuenta» (account-ui): si hay sesión, la ficha deja recomendar

  // Las carátulas aparecen con un fundido cuando terminan de cargar.
  document.addEventListener('load', e => { if (e.target.classList?.contains('cover__img')) e.target.classList.add('is-loaded'); }, true);
  const markLoaded = () => document.querySelectorAll('.cover__img:not(.is-loaded)').forEach(img => { if (img.complete && img.naturalWidth) img.classList.add('is-loaded'); });

  // ---------- Filtros ----------
  const genreSel = $('fGenre');
  catalog.genres().then(list => genreSel.insertAdjacentHTML('beforeend', list.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join(''))).catch(() => {});

  // Con el catálogo en línea se espera a que pares de escribir antes de buscar
  let qTimer = 0;
  $('q').addEventListener('input', e => {
    state.q = e.target.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(render, catalog.mode === 'remote' ? 250 : 0);
  });
  const segs = [...document.querySelectorAll('.seg')];
  const syncThumbs = instant => segs.forEach(f => moveThumb(f, { instant }));
  document.querySelectorAll('input[name="platform"]').forEach(r => r.addEventListener('change', () => { state.platform = r.value; sound.play('tick'); syncThumbs(); render(); }));
  document.querySelectorAll('input[name="players"]').forEach(r => r.addEventListener('change', () => { state.players = Number(r.value); sound.play('tick'); syncThumbs(); render(); }));
  new ResizeObserver(() => { syncThumbs(true); moveInk(tabsEl, tabs.find(t => t.dataset.tab === state.tab), { instant: true }); }).observe(document.querySelector('.filters'));
  if (document.fonts?.ready) document.fonts.ready.then(() => syncThumbs(true));
  genreSel.addEventListener('change', () => { state.genre = genreSel.value; sound.play('tick'); render(); });
  $('fSort').addEventListener('change', e => { state.sort = e.target.value; sound.play('tick'); render(); });

  function clearFilters() {
    Object.assign(state, { q: '', platform: '', genre: '', players: 0 });
    $('q').value = '';
    genreSel.value = '';
    document.querySelector('input[name="platform"][value=""]').checked = true;
    document.querySelector('input[name="players"][value="0"]').checked = true;
    syncThumbs();
    render();
  }
  $('clearBtn').addEventListener('click', () => {
    if (state.tab !== 'all' && !hasFilters()) setTab('all');
    clearFilters();
    sound.play('pop');
    $('q').focus();
  });
  const hasFilters = () => !!(state.q || state.platform || state.genre || state.players);

  // ---------- Pestañas ----------
  const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
  const tabsEl = document.querySelector('.tabs');
  function setTab(tab, { instant = false } = {}) {
    state.tab = tab;
    tabs.forEach(t => {
      const on = t.dataset.tab === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
    });
    moveInk(tabsEl, tabs.find(t => t.dataset.tab === tab), { instant });
    render();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => { sound.play('tick'); setTab(t.dataset.tab); });
    t.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const next = tabs[(i + d + tabs.length) % tabs.length];
      next.focus();
      next.click();
    });
  });
  setTab('all', { instant: true });

  // ---------- Render ----------
  function marks(id) {
    return ['fav', 'own', 'done'].filter(k => store.has(k, id))
      .map(k => `<span style="color:${MARK_COLORS[k]}">${ICONS[k]}</span>`).join('');
  }

  function tileHTML(g) {
    const label = `${g.title}, ${g.platform}, ${g.year ?? 'sin fecha'}`;
    const meta = [g.year ?? 'Próximamente', g.genres?.[0]].filter(Boolean).map(esc).join(', ');
    return `<li><button class="tile" type="button" data-id="${esc(g.id)}" aria-label="${esc(label)}">
      <span class="tile__frame">${caseHTML(g, 'sm')}<span class="tile__marks">${marks(g.id)}</span></span>
      <span class="tile__name" aria-hidden="true">${esc(g.title)}</span>
      <span class="tile__meta" aria-hidden="true">${meta}</span>
    </button></li>`;
  }

  function syncCounts() {
    const counts = { all: catalogTotal ? num(catalogTotal) : '', fav: store.list('fav').length, own: store.list('own').length, done: store.list('done').length };
    document.querySelectorAll('[data-count]').forEach(el => { el.textContent = counts[el.dataset.count]; });
    return counts;
  }

  // Al cerrar la ficha: se repintan las marcas sin perder lo ya cargado ni la posición
  function refreshMarks() {
    if (state.tab !== 'all') return render({ animate: false });
    $('grid').querySelectorAll('.tile').forEach(t => { t.querySelector('.tile__marks').innerHTML = marks(t.dataset.id); });
    syncCounts();
  }

  async function render({ animate = true, append = false } = {}) {
    const my = ++seq;
    const gridEl = $('grid');
    const offset = append ? current.length : 0;
    gridEl.setAttribute('aria-busy', 'true');
    let games, n;
    try {
      if (state.tab === 'all') {
        ({ games, total: n } = await catalog.page({ ...state, offset, limit: PAGE }));
      } else {
        const mine = await catalog.many(store.list(state.tab));
        games = filterGames(mine, { ...state, sort: state.sort === 'popular' ? '' : state.sort });
        n = games.length;
      }
    } catch (err) {
      console.error(err);
      games = []; n = 0;
    }
    if (my !== seq) return;
    gridEl.removeAttribute('aria-busy');
    if (state.tab === 'all' && !hasFilters()) catalogTotal = n;
    current = append ? [...current, ...games] : games;
    total = n;
    const html = games.map(tileHTML).join('');
    if (append) gridEl.insertAdjacentHTML('beforeend', html); else gridEl.innerHTML = html;
    markLoaded();
    if (animate && booted) enterTiles([...gridEl.querySelectorAll('.tile')].slice(offset), { fast: true, max: 24, append });
    $('moreBtn').hidden = current.length >= total;
    const counts = syncCounts();

    countUp($('status'), n, { from: booted ? shown : n, duration: 380, format: v => (v === 1 ? '1 juego' : `${num(v)} juegos`) });
    shown = n;
    $('randomBtn').disabled = n === 0;

    const empty = $('empty');
    const wasHidden = empty.hidden;
    empty.hidden = n > 0;
    if (!n && wasHidden && booted) rise(empty);
    if (!n) {
      const collection = { fav: 'favoritos', own: 'juegos que tienes', done: 'juegos terminados' }[state.tab];
      if (collection && !counts[state.tab]) {
        $('emptyTitle').textContent = `Aún no hay ${collection}`;
        $('emptyText').textContent = 'Abre la ficha de un juego y márcalo desde allí.';
        $('clearBtn').textContent = 'Ver todos los juegos';
      } else {
        $('emptyTitle').textContent = state.q ? `Ningún juego coincide con «${state.q}»` : 'Ningún juego coincide';
        $('emptyText').textContent = 'Prueba con otra palabra o quita algún filtro.';
        $('clearBtn').textContent = 'Quitar filtros';
      }
    }
  }

  // ---------- Cargar más al llegar al final ----------
  const moreBtn = $('moreBtn');
  async function loadMore() {
    if (loadingMore || state.tab !== 'all' || current.length >= total) return;
    loadingMore = true;
    moreBtn.disabled = true;
    try { await render({ append: true }); } finally { loadingMore = false; moreBtn.disabled = false; }
  }
  moreBtn.addEventListener('click', loadMore);
  new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && view === 'catalog') loadMore(); }, { rootMargin: '800px 0px' }).observe(moreBtn);

  // ---------- Rejilla: abrir y moverse con flechas ----------
  const grid = $('grid');
  grid.addEventListener('click', e => {
    const t = e.target.closest('.tile');
    if (t) openDetail(t.dataset.id, t);
  });
  initTilt(grid);
  grid.addEventListener('keydown', e => {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    const tiles = [...grid.querySelectorAll('.tile')];
    const i = tiles.indexOf(tile);
    const top = tiles[0].getBoundingClientRect().top;
    const cols = Math.max(1, tiles.filter(t => Math.abs(t.getBoundingClientRect().top - top) < 4).length);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = tiles[i + step];
    if (next) { next.focus(); next.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); sound.play('tick'); }
  });

  // ---------- Ficha ----------
  const sheet = $('sheet');
  let opener = null;

  const artImg = id => `<img src="${artSrc(id, '720p')}" srcset="${artSrc(id, '720p')} 1x, ${artSrc(id, '1080p')} 2x" alt="">`;
  function artHTML(g) {
    if (g.art) return artImg(g.art);
    if (g.cover) { const c = coverSrc(g.cover, 'md'); return `<img src="${c.src}" srcset="${c.srcset}" alt="">`; }
    if (localCover(g.id)) return `<img src="${localCover(g.id).file}" alt="">`;
    return coverHTML(g, 'md');
  }
  const stat = (v, label, fmt) => (v == null
    ? `<li><b>—</b><span>${label}</span></li>`
    : `<li><b data-to="${v}"${fmt ? ` data-fmt="${fmt}"` : ''}>${fmt === 'h' ? `~${v} h` : v}</b><span>${label}</span></li>`);

  function detailHTML(g) {
    const pressed = k => (k === 'compare' ? store.compare().includes(g.id) : store.has(k, g.id));
    return `<button class="icon-btn sheet__link" type="button" data-link aria-label="Copiar enlace del juego" title="Copiar enlace">${ICONS.link}</button>
      <button class="icon-btn sheet__close" type="button" data-close aria-label="Cerrar ficha">${ICONS.close}</button>
      <div class="ocase" style="--c:${g.color}">
      <span class="ocase__shadow" aria-hidden="true"></span><span class="ocase__shell ocase__shell--l" aria-hidden="true"></span><span class="ocase__shell ocase__shell--r" aria-hidden="true"></span>
      <div class="ocase__tray" aria-hidden="true">
        <span class="ocase__slot">${cardHTML(g)}</span>
        <span class="ocase__mark"><i></i><i></i></span>
        <span class="ocase__ridges"><i></i><i></i><i></i></span>
        ${g.score != null ? `<span class="ocase__score"><b>${g.score}</b>nota</span>` : ''}
      </div>
      <span class="ocase__hinge" aria-hidden="true"></span>
      <div class="ocase__lid">
      <span class="ocase__clip ocase__clip--t" aria-hidden="true"></span><span class="ocase__clip ocase__clip--b" aria-hidden="true"></span>
      <div class="ocase__paper">
      <div class="d-art" aria-hidden="true">${artHTML(g)}</div>
      <div class="d-info">
      <h2 class="d-title" id="sheetTitle">${esc(g.title)}</h2>
      <p class="d-dev">${esc(g.dev ?? 'Estudio sin confirmar')} para ${platformText(g)}</p>
      <ul class="d-stats">
        <li><b>${g.year ?? '—'}</b><span>${g.year ? 'Año' : 'Sin fecha'}</span></li>
        ${stat(g.players, g.players === 1 ? 'Jugador' : 'Jugadores')}
        ${stat(g.hours, 'Duración', 'h')}
        ${stat(g.score, 'Nota')}
      </ul>
      <p class="d-blurb${g.blurb ? '' : ' is-loading'}">${g.blurb ? esc(g.blurb) : ''}</p>
      <div class="d-genres">${(g.genres ?? []).map(x => `<button class="chip" type="button" data-genre="${esc(x)}" aria-label="Ver juegos de ${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <div class="d-actions">${ACTIONS.map(a => {
        const on = pressed(a.key);
        return `<button class="act" type="button" data-act="${a.key}" aria-pressed="${on}" data-on="${a.on}" data-off="${a.off}">${ICONS[a.key]}<span>${on ? a.on : a.off}</span></button>`;
      }).join('')}${acct?.signedIn() ? `<button class="act act--rec" type="button" data-rec>${ICONS.send}<span>Recomendar a un amigo</span></button>` : ''}</div>
      <section class="d-similar" hidden></section>
      </div></div></div></div>`;
  }

  // Lo que tarda en llegar (descripción, imagen grande, parecidos) se rellena con la ficha ya abierta
  function fillDetail(g) {
    const id = g.id;
    const body = $('sheetBody');
    Promise.resolve(g.blurb == null && catalog.mode === 'remote' ? catalog.get(id) : g).then(full => {
      if (openId !== id) return;
      const p = body.querySelector('.d-blurb');
      p.classList.remove('is-loading');
      p.textContent = full?.blurb || 'Todavía no hay descripción de este juego.';
      if (full?.art && full.art !== g.art) {
        const img = new Image();
        img.onload = () => { if (openId === id) body.querySelector('.d-art').innerHTML = artImg(full.art); };
        img.src = artSrc(full.art, '720p');
      }
    }).catch(() => {});
    catalog.similar(g).then(list => {
      if (openId !== id || !list.length) return;
      const sec = body.querySelector('.d-similar');
      sec.innerHTML = `<h3>Si te gusta, prueba</h3><ul>${list.map(o => `<li><button type="button" data-open="${esc(o.id)}" aria-label="${esc(o.title)}">${coverHTML(o, 'sm')}<span class="n" aria-hidden="true">${esc(o.title)}</span></button></li>`).join('')}</ul>`;
      sec.hidden = false;
      markLoaded();
      if (motionOn()) sec.querySelectorAll('li').forEach((li, i) => rise(li)?.effect.updateTiming({ delay: i * 50 }));
    }).catch(() => {});
  }

  async function openDetail(id, from) {
    id = String(id);
    const g = catalog.peek(id) ?? await catalog.get(id).catch(() => null);
    if (!g) return;
    openId = id;
    const body = $('sheetBody');
    const wasOpen = sheet.open;
    const fromCover = !wasOpen && from?.closest?.('.tile, .htile')?.querySelector('.gcase, .cover');
    store.set('recent', pushRecent(store.get('recent', []), id));
    // La dirección pasa a ser la del juego (sin añadir pasos al historial) para poder compartirla
    try { history.replaceState(history.state, '', gameHash(g)); } catch { /* sin historial */ }
    document.title = `${g.title} · CLICK!`;
    body.innerHTML = detailHTML(g);
    body.scrollTop = 0;
    body.querySelector('.ocase__paper').scrollTop = 0;
    markLoaded();
    let wait = 0;
    if (!wasOpen) {
      opener = from || document.activeElement;
      sheet.showModal();
      document.dispatchEvent(new Event('click:toplayer'));
      requestAnimationFrame(() => sheet.classList.add('is-open'));
      // La caja cerrada vuela desde su casilla y la tapa se abre sobre la bisagra.
      wait = openCase(sheet, body.querySelector('.ocase'), caseHTML(g, 'md'), fromCover, () => sound.play('click'));
      sound.play('open');
    } else {
      // Otro juego con la caja ya abierta: se cambia el cartucho y la hoja.
      swapCard(body.querySelector('.gcard'));
      enterSheet(body);
      sound.play('tick');
    }
    fillDetail(g);
    body.querySelectorAll('.d-stats b[data-to]').forEach((b, i) => setTimeout(() =>
      countUp(b, Number(b.dataset.to), { duration: 700, format: v => (b.dataset.fmt === 'h' ? `~${v} h` : String(v)) }), wait + 220 + i * 60));
    sheet.querySelector('[data-close]').focus({ preventScroll: true });
  }

  let closing = false;
  function closeSheet() {
    if (!sheet.open || closing) return;
    closing = true;
    sheet.classList.remove('is-open');
    sound.play('close');
    const done = () => {
      closing = false; sheet.close(); openId = null; refreshMarks();
      leaveGameUrl();
      if (view === 'home') { home.render(); home.focus(); } else restoreFocus();
    };
    closeWindow(sheet, done);
  }
  function restoreFocus() {
    const target = opener && document.contains(opener) ? opener : grid.querySelector(`[data-id="${CSS.escape(opener?.dataset?.id || '')}"]`);
    (target || $('q')).focus({ preventScroll: false });
  }
  sheet.addEventListener('cancel', e => { e.preventDefault(); closeSheet(); });
  function leaveGameUrl() {
    document.title = BASE_TITLE;
    if (gameFromHash(location.hash)) {
      try { history.replaceState(history.state, '', HASH[view] || location.pathname + location.search); } catch { /* sin historial */ }
    }
  }
  async function copyLink(btn) {
    const g = catalog.peek(openId);
    if (!g) return;
    const url = location.origin + gamePath(g); // con vista previa al compartir
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: g.title, url }); return; }
      await navigator.clipboard.writeText(url);
    } catch (err) {
      if (err?.name === 'AbortError') return; // cerró el menú de compartir
      prompt('Copia el enlace del juego:', url);
      return;
    }
    btn.innerHTML = ICONS.check;
    btn.setAttribute('aria-label', 'Enlace copiado');
    btn.classList.add('is-done');
    sound.play('tick');
    setTimeout(() => { btn.innerHTML = ICONS.link; btn.setAttribute('aria-label', 'Copiar enlace del juego'); btn.classList.remove('is-done'); }, 1800);
  }
  sheet.addEventListener('click', e => {
    if (e.target === sheet) return closeSheet(); // clic en el fondo
    if (e.target.closest('[data-close]')) return closeSheet();
    const link = e.target.closest('[data-link]');
    if (link) return copyLink(link);
    const open = e.target.closest('[data-open]');
    if (open) return openDetail(open.dataset.open);
    const chip = e.target.closest('[data-genre]');
    if (chip) {
      clearFilters();
      state.genre = chip.dataset.genre;
      genreSel.value = state.genre;
      if (state.tab !== 'all') setTab('all');
      render();
      closeSheet();
      return;
    }
    const act = e.target.closest('[data-act]');
    if (act) return toggleAction(act);
    if (e.target.closest('[data-rec]')) { const g = catalog.peek(openId); if (g) acct?.recommend(g); }
  });

  function toggleAction(btn) {
    const k = btn.dataset.act;
    let on;
    if (k === 'compare') {
      on = !store.compare().includes(openId);
      if (on) store.addCompare(openId); else store.removeCompare(openId);
      renderTray();
    } else {
      on = store.toggle(k, openId);
    }
    btn.setAttribute('aria-pressed', on);
    btn.querySelector('span').textContent = on ? btn.dataset.on : btn.dataset.off;
    btn.classList.remove('is-pop');
    if (on) { void btn.offsetWidth; btn.classList.add('is-pop'); }
    sound.play(on ? 'pop' : 'tick');
    if (on) burst(btn, { x: 25, colors: k === 'fav' ? ['#FF4554', '#FFD23F', '#FF8FB1'] : ['#00C3E3', '#FF4554', '#FFD23F'] });
    const counts = { fav: store.list('fav').length, own: store.list('own').length, done: store.list('done').length };
    document.querySelectorAll('[data-count]').forEach(el => { if (el.dataset.count in counts) el.textContent = counts[el.dataset.count]; });
  }

  // ---------- Comparar ----------
  const tray = $('tray');
  let trayIds = [];
  function renderTray() {
    const all = store.compare();
    const missing = all.filter(id => !catalog.peek(id));
    if (missing.length) catalog.many(missing).then(got => { if (got.length) renderTray(); }).catch(() => {});
    const ids = all.filter(id => catalog.peek(id));
    const fresh = ids.filter(id => !trayIds.includes(id));
    tray.hidden = ids.length === 0;
    document.body.classList.toggle('has-tray', ids.length > 0);
    const slots = [0, 1].map(i => ids[i]
      ? `<div class="tray__slot" title="${esc(catalog.peek(ids[i]).title)}">${coverHTML(catalog.peek(ids[i]), 'xs')}</div>`
      : '<div class="tray__slot tray__slot--empty"></div>');
    $('traySlots').innerHTML = slots.join('');
    $('compareBtn').disabled = ids.length < 2;
    $('compareBtn').textContent = ids.length < 2 ? 'Elige otro juego' : 'Comparar';
    if (trayIds.length) fresh.forEach(id => pop($('traySlots').children[ids.indexOf(id)]));
    if (ids.length === 2 && trayIds.length < 2) bump($('compareBtn'), 1.12);
    trayIds = ids;
  }
  $('trayClear').addEventListener('click', () => {
    store.clearCompare();
    renderTray();
    sound.play('close');
    if (sheet.open && openId) openDetail(openId);
    $('q').focus();
  });

  const dlg = $('compareDlg');
  $('compareBtn').addEventListener('click', () => {
    const [a, b] = store.compare().map(id => catalog.peek(id)).filter(Boolean);
    if (!a || !b) return;
    $('compareBody').innerHTML = compareHTML(a, b);
    dlg.showModal();
    document.dispatchEvent(new Event('click:toplayer'));
    requestAnimationFrame(() => requestAnimationFrame(() => dlg.classList.add('is-open')));
    sound.play('open');
    if (motionOn()) {
      dlg.querySelectorAll('.vs thead .cover').forEach((c, i) => c.animate(
        [{ transform: `translateX(${i ? 40 : -40}px) rotate(${i ? 8 : -8}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 560, delay: 80, easing: 'cubic-bezier(0.22, 1.25, 0.4, 1)', fill: 'backwards' }));
      dlg.querySelectorAll('.vs tbody tr').forEach((r, i) => rise(r)?.effect.updateTiming({ delay: 200 + i * 50 }));
      dlg.querySelectorAll('.vs td.win').forEach(td => setTimeout(() => bump(td, 1.25), 650));
    }
  });
  function closeCompare() {
    dlg.classList.remove('is-open');
    sound.play('close');
    setTimeout(() => dlg.close(), reduced() ? 0 : 200);
  }
  dlg.addEventListener('cancel', e => { e.preventDefault(); closeCompare(); });
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('[data-close]')) closeCompare();
  });

  function compareHTML(a, b) {
    const row = (label, va, vb, better, show = v => v, note = '') => {
      const fmt = v => (v == null ? '—' : show(v));
      const known = va != null && vb != null;
      const wa = known && better && better(va, vb) > 0, wb = known && better && better(vb, va) > 0;
      return `<tr><th scope="row">${label}</th><td class="${wa ? 'win' : ''}">${fmt(va)}${wa && note ? `<small>${note}</small>` : ''}</td><td class="${wb ? 'win' : ''}">${fmt(vb)}${wb && note ? `<small>${note}</small>` : ''}</td></tr>`;
    };
    const diff = (x, y) => x - y;
    return `<table class="vs">
      <thead><tr><th scope="col"><span class="sr-only">Dato</span></th>
        <th scope="col">${coverHTML(a, 'sm')}${esc(a.title)}</th>
        <th scope="col">${coverHTML(b, 'sm')}${esc(b.title)}</th></tr></thead>
      <tbody>
        ${row('Nota', a.score, b.score, diff, v => v, 'Mejor valorado')}
        ${row('Jugadores', a.players, b.players, diff, v => `hasta ${v}`, 'Más jugadores')}
        ${row('Duración', a.hours, b.hours, null, v => `~${v} h`)}
        ${row('Año', a.year, b.year, diff, v => v, 'Más reciente')}
        <tr><th scope="row">Consola</th><td class="txt">${esc(a.platforms.join(' y '))}</td><td class="txt">${esc(b.platforms.join(' y '))}</td></tr>
        <tr><th scope="row">Géneros</th><td class="txt">${esc(a.genres.join(', ') || '—')}</td><td class="txt">${esc(b.genres.join(', ') || '—')}</td></tr>
        <tr><th scope="row">Estudio</th><td class="txt">${esc(a.dev ?? '—')}</td><td class="txt">${esc(b.dev ?? '—')}</td></tr>
      </tbody></table>`;
  }

  // ---------- ¿A qué juego? ----------
  async function rollRandom() {
    if (rolling || !current.length) return;
    rolling = true;
    const tiles = [...grid.querySelectorAll('.tile')];
    // Con más juegos de los cargados, el elegido sale de todo el catálogo filtrado
    const picking = state.tab === 'all' && total > current.length ? catalog.random(state).catch(() => null) : Promise.resolve(null);
    const guess = tiles[Math.floor(Math.random() * tiles.length)];
    if (!reduced() && tiles.length > 1) {
      const visible = tiles.filter(t => { const r = t.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
      const pool = visible.length > 1 ? visible : tiles;
      let delay = 45, prev = null;
      for (let step = 0; step < 10; step++) {
        let t;
        do { t = pool[Math.floor(Math.random() * pool.length)]; } while (t === prev && pool.length > 1);
        prev?.classList.remove('is-picked');
        t.classList.add('is-picked');
        bump(t.querySelector('.tile__frame'), 1.06);
        prev = t;
        sound.play('tick');
        await new Promise(r => setTimeout(r, delay));
        delay *= 1.15;
      }
      prev?.classList.remove('is-picked');
    }
    const chosen = await picking;
    const final = chosen ? tiles.find(t => t.dataset.id === chosen.id) : guess;
    if (!reduced() && final) {
      final.classList.add('is-picked');
      final.scrollIntoView({ block: 'center', behavior: 'smooth' });
      sound.play('pop');
      await new Promise(r => setTimeout(r, 250));
      win(final.querySelector('.tile__frame'));
      burst(final, { count: 16, y: final.offsetHeight * 0.4 });
      await new Promise(r => setTimeout(r, 520));
      final.classList.remove('is-picked');
    }
    rolling = false;
    openDetail(chosen?.id ?? guess.dataset.id, final);
  }
  $('randomBtn').addEventListener('click', rollRandom);

  // ---------- Barra superior ----------
  const soundBtn = $('soundBtn');
  function syncSound() {
    soundBtn.setAttribute('aria-pressed', sound.muted);
    soundBtn.setAttribute('aria-label', sound.muted ? 'Activar sonidos' : 'Silenciar sonidos');
  }
  sound.setMuted(store.get('muted', false));
  syncSound();
  function toggleSound() { store.set('muted', sound.toggle()); syncSound(); sound.play('tick'); }
  soundBtn.addEventListener('click', toggleSound);

  const themeBtn = $('themeBtn');
  function syncTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    themeBtn.setAttribute('aria-label', dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro');
  }
  function toggleTheme(from = themeBtn) {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    sound.play('tick');
    themeReveal(from, () => {
      document.documentElement.dataset.theme = next;
      store.set('theme', next);
      syncTheme();
    });
  }
  syncTheme();
  themeBtn.addEventListener('click', () => toggleTheme());

  // ---------- Animaciones: botón y aviso ----------
  const motionBtn = $('motionBtn');
  function syncMotion() {
    const on = motionOn();
    motionBtn.setAttribute('aria-pressed', on);
    motionBtn.setAttribute('aria-label', on ? 'Desactivar animaciones' : 'Activar animaciones');
  }
  function setMotion(mode) {
    document.documentElement.dataset.motion = mode;
    store.set('motion', mode);
    syncMotion();
  }
  syncMotion();
  motionBtn.addEventListener('click', () => {
    setMotion(motionOn() ? 'reduced' : 'full');
    sound.play('tick');
    if (motionOn()) enterTiles(grid.querySelectorAll('.tile'), { fast: true });
  });
  const toast = $('motionToast');
  const systemReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function maybeShowToast() {
    if (!systemReduced || store.get('motion', null)) return;
    toast.hidden = false;
  }
  $('motionToastOn').addEventListener('click', async () => {
    toast.hidden = true;
    setMotion('full');
    await runBoot({ store, sound, replay: true });
    enterPage(sound);
  });
  $('motionToastNo').addEventListener('click', () => { toast.hidden = true; setMotion('reduced'); });

  // ---------- Vistas: inicio (menú de consola) y catálogo ----------
  const HASH = { catalog: '#juegos', calendar: '#lanzamientos' };
  const viewFromHash = () => (gameFromHash(location.hash) ? 'catalog' : Object.keys(HASH).find(v => HASH[v] === location.hash) || 'home');
  const BASE_TITLE = document.title;
  // Abrir el juego de un enlace; si no existe, queda el catálogo
  async function openFromHash() {
    const id = gameFromHash(location.hash);
    if (!id) return;
    await openDetail(id);
    if (openId !== id) { if (sheet.open) closeSheet(); else leaveGameUrl(); }
  }
  let view = viewFromHash();
  document.body.dataset.view = view;
  const calendar = initCalendar({ store, sound });
  const HINTS = {
    calendar: [['B', 'Inicio', 'back'], ['/', 'Buscar', 'search']],
    home: [['A', 'Abrir', 'open'], ['R', 'Al azar', 'random'], ['/', 'Buscar', 'search']],
    catalog: [['B', 'Inicio', 'back'], ['A', 'Abrir', 'open'], ['/', 'Buscar', 'search'], ['R', 'Al azar', 'random']],
  };
  function renderHints() {
    $('hintKeys').innerHTML = HINTS[view].map(([k, label, act]) =>
      `<li><button class="hint" type="button" data-hint="${act}" tabindex="-1"><kbd>${k}</kbd>${label}</button></li>`).join('');
  }
  $('hintKeys').addEventListener('click', e => {
    const h = e.target.closest('[data-hint]')?.dataset.hint;
    if (h === 'back') showView('home');
    else if (h === 'random') runApp('random');
    else if (h === 'search') runApp('search');
    else if (h === 'open') (view === 'home' ? home.focus() : grid.querySelector('.tile')?.focus());
  });

  async function showView(next, { push = true } = {}) {
    if (next === view) return;
    const prev = view;
    view = next;
    if (push) {
      try { history.pushState({ view: next }, '', HASH[next] || location.pathname + location.search); } catch { /* sin historial */ }
    }
    sound.play(next === 'home' ? 'close' : 'open');
    await switchView(prev, next, () => {
      document.body.dataset.view = next;
      renderHints();
      window.scrollTo(0, 0);
    });
    if (next === 'catalog') {
      syncThumbs(true);
      moveInk(tabsEl, tabs.find(t => t.dataset.tab === state.tab), { instant: true });
      enterTiles(grid.querySelectorAll('.tile'), { fast: true, max: 24 });
    } else if (next === 'calendar') {
      calendar.show();
    } else {
      home.render();
      home.focus();
    }
  }
  window.addEventListener('popstate', async () => {
    await showView(viewFromHash(), { push: false });
    if (gameFromHash(location.hash) && gameFromHash(location.hash) !== openId) openFromHash();
  });

  async function runApp(app, btn) {
    if (app === 'search') {
      await showView('catalog');
      $('q').focus(); $('q').select();
    } else if (app === 'fav' || app === 'own' || app === 'done' || app === 'all') {
      if (state.tab !== app) setTab(app, { instant: true });
      await showView('catalog');
      tabs.find(t => t.dataset.tab === app)?.focus({ preventScroll: true });
    } else if (app === 'compare') {
      if (store.compare().length >= 2) $('compareBtn').click();
      else if (btn) {
        const label = btn.querySelector('.app-btn__label');
        label.textContent = 'Elige 2 juegos desde su ficha';
        btn.classList.add('is-hinting');
        bump(btn, 1.1);
        sound.play('tick');
        setTimeout(() => { label.textContent = 'Comparar'; btn.classList.remove('is-hinting'); }, 2200);
      }
    } else if (app === 'calendar') {
      await showView('calendar');
    } else if (app === 'random') {
      if (view !== 'catalog') { await showView('catalog'); await new Promise(r => setTimeout(r, reduced() ? 0 : 260)); }
      rollRandom();
    }
  }

  const home = initHome({
    store, sound, catalog,
    total: () => (catalogTotal ? num(catalogTotal) : ''),
    actions: {
      open: (id, el) => openDetail(id, el),
      catalog: tab => runApp(tab),
      app: (app, btn) => runApp(app, btn),
    },
  });
  home.render();
  renderHints();

  function goHome() {
    if (sheet.open) closeSheet();
    showView('home');
  }
  $('homeLink').addEventListener('click', e => { e.preventDefault(); goHome(); sound.play('tick'); });

  // ---------- Monedas: se ganan tocando los iconos del fondo ----------
  const coinsEl = $('coins');
  const showCoins = n => {
    coinsEl.hidden = n <= 0;
    $('coinsN').textContent = String(n);
    coinsEl.title = `${n} ${n === 1 ? 'moneda' : 'monedas'}: toca los iconos del fondo para ganar más`;
  };
  // Sin cuenta, las monedas se guardan en este aparato; con cuenta, las cuenta el servidor
  const wallet = createWallet({ store });
  wallet.onChange(showCoins);
  showCoins(wallet.value());
  initBackdrop({
    sound,
    onCoin() {
      const n = wallet.tap();
      if (motionOn()) coinsEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)', offset: 0.35 }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
      if (n % 10 === 0) { burst(coinsEl, { colors: ['#FFC42E', '#FF4554', '#00C3E3'], count: 14 }); setTimeout(() => sound.play('fanfare'), 120); }
    },
  });

  // ---------- Cuenta: entrar con un código, listas y monedas en la nube ----------
  acct = initAccount({
    url: SUPABASE_URL, key: SUPABASE_KEY, store, sound, wallet, catalog,
    openGame: id => openDetail(id),
    // __CLICK_TURNSTILE__ solo lo ponen las pruebas, para usar un Turnstile falso
    captchaKey: window.__CLICK_TURNSTILE__ ?? TURNSTILE_SITE_KEY,
    open(d) {
      d.showModal();
      document.dispatchEvent(new Event('click:toplayer'));
      requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add('is-open')));
    },
    close(d) {
      d.classList.remove('is-open');
      sound.play('close');
      setTimeout(() => d.close(), reduced() ? 0 : 200);
    },
    onSynced() {
      renderTray();
      render({ animate: false });
      if (view === 'home') home.render();
    },
  });

  // ---------- Batería (sólo si el navegador la da) ----------
  navigator.getBattery?.().then(b => {
    const paint = () => {
      const pct = Math.round(b.level * 100);
      $('battery').hidden = false;
      $('batteryPct').textContent = `${pct}%`;
      $('batteryLevel').style.transform = `scaleX(${b.level})`;
      $('battery').classList.toggle('is-low', pct <= 20 && !b.charging);
      $('battery').classList.toggle('is-charging', b.charging);
      $('battery').setAttribute('aria-label', `Batería ${pct}%${b.charging ? ', cargando' : ''}`);
    };
    paint();
    b.addEventListener('levelchange', paint);
    b.addEventListener('chargingchange', paint);
  }).catch(() => {});

  const clock = $('clock');
  const tick = () => {
    const d = new Date();
    const [hh, mm] = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }).split(':');
    clock.innerHTML = `${esc(hh)}<span class="colon">:</span>${esc(mm)}`;
    clock.dateTime = d.toISOString();
  };
  tick();
  setInterval(tick, 15000);

  // ---------- Mandos laterales (atajos de ratón) ----------
  document.querySelectorAll('.rail').forEach(rail => rail.addEventListener('click', e => {
    const b = e.target.closest('.rbtn');
    if (!b) return;
    const what = b.dataset.rail;
    if (what === 'sound') toggleSound();
    else if (what === 'theme') toggleTheme(b);
    else if (what === 'random') { bump(b, 1.2); runApp('random'); }
    else if (what === 'home') { goHome(); sound.play('tick'); }
    else sound.play('tick');
  }));

  // ---------- Atajos de teclado ----------
  // Con cualquier ventana abierta (ficha, cara a cara, cuenta) los atajos no actúan: manda la ventana
  const modalOpen = () => !!document.querySelector('dialog[open]');
  window.addEventListener('keydown', e => {
    if (document.body.classList.contains('is-booting') || e.metaKey || e.ctrlKey || e.altKey) return;
    // Las casillas de radio no son escribir: desde ellas, B y Escape siguen volviendo al inicio.
    const typing = e.target.matches('input:not([type="radio"]):not([type="checkbox"]), select, textarea');
    if (e.key === '/' && !typing && !modalOpen() && view === 'catalog') {
      e.preventDefault();
      $('q').focus();
      $('q').select();
    } else if ((e.key === 'r' || e.key === 'R') && !typing && !modalOpen()) {
      bump(document.querySelector('.rbtn--a'), 1.25);
      runApp('random');
    } else if (e.key === 'Escape' && e.target === $('q') && $('q').value) {
      $('q').value = '';
      state.q = '';
      render();
    } else if ((e.key === 'Escape' || e.key === 'Backspace' || e.key === 'b' || e.key === 'B') && !typing && view !== 'home' && !modalOpen()) {
      e.preventDefault();
      showView('home');
    } else if ((e.key === 'a' || e.key === 'A') && !typing && !modalOpen() && document.activeElement?.matches('button')) {
      document.activeElement.click();
    } else if (e.key === '/' && !typing && view !== 'catalog') {
      e.preventDefault();
      runApp('search');
    } else if (e.key === 'ArrowDown' && e.target === $('q')) {
      const first = grid.querySelector('.tile');
      if (first) { e.preventDefault(); first.focus(); }
    }
  });

  render();
  renderTray();

  // Lo llama main.js cuando termina el arranque.
  return {
    afterBoot() {
      booted = true;
      enterPage(sound);
      if (view === 'home') home.focus();
      else if (view === 'calendar') calendar.show();
      maybeShowToast();
      openFromHash();
    },
  };
}
