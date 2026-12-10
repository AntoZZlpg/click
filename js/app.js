import { GAMES } from './data.js';
import { filterGames, allGenres } from './search.js';
import { coverHTML, caseHTML, boxHTML, esc } from './cover.js';
import { initBackdrop } from './backdrop.js';
import { initCalendar } from './calendar.js';
import { COVERS } from './covers.js';
import { runBoot } from './boot.js';
import { initHome, pushRecent } from './home.js';
import { motionOn, enterPage, enterTiles, initTilt, moveInk, moveThumb, countUp, enterSheet, openWindow, closeWindow, switchView, burst, bump, pop, rise, win, themeReveal } from './motion.js';

const $ = id => document.getElementById(id);
const byId = new Map(GAMES.map(g => [g.id, g]));
const reduced = () => !motionOn();

const ICONS = {
  box: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="12" height="18" rx="2.2" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M9 4.2 3.5 6.6v12.6L9 20.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><rect x="12.5" y="6.5" width="5" height="6.5" rx="1" fill="currentColor"/></svg>',
  fav: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .7-4.4 4.1 1.2 5.9L12 16.5l-5.4 2.9 1.2-5.9L3.4 9.4l6-.7z" fill="currentColor"/></svg>',
  own: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3.5" width="14" height="17" rx="3" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M9 8h6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  done: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  compare: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="7.5" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="13.5" y="5" width="7.5" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
};
const MARK_COLORS = { fav: '#D62839', own: '#2D2D30', done: '#0090A8' };

const ACTIONS = [
  { key: 'fav', on: 'En favoritos', off: 'Añadir a favoritos' },
  { key: 'own', on: 'Lo tengo', off: 'Marcar que lo tengo' },
  { key: 'done', on: 'Terminado', off: 'Marcar terminado' },
  { key: 'compare', on: 'En comparación', off: 'Comparar' },
];

export function startApp({ store, sound }) {
  const state = { q: '', platform: '', genre: '', players: 0, sort: 'score', tab: 'all' };
  let current = [];
  let openId = null;
  let rolling = false;
  let shown = 0;       // cifra mostrada en «N juegos», para que cuente desde ahí
  let booted = false;  // hasta que termina la entrada, el render no anima

  // Las carátulas aparecen con un fundido cuando terminan de cargar.
  document.addEventListener('load', e => { if (e.target.classList?.contains('cover__img')) e.target.classList.add('is-loaded'); }, true);
  const markLoaded = () => document.querySelectorAll('.cover__img:not(.is-loaded)').forEach(img => { if (img.complete && img.naturalWidth) img.classList.add('is-loaded'); });

  // ---------- Filtros ----------
  const genreSel = $('fGenre');
  genreSel.insertAdjacentHTML('beforeend', allGenres(GAMES).map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join(''));

  $('q').addEventListener('input', e => { state.q = e.target.value; render(); });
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
  const tabs = [...document.querySelectorAll('[role="tab"]')];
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
    const label = `${g.title}, ${g.platform}, ${g.year}`;
    return `<li><button class="tile" type="button" data-id="${g.id}" aria-label="${esc(label)}">
      <span class="tile__frame">${caseHTML(g, 'sm')}<span class="tile__marks">${marks(g.id)}</span></span>
      <span class="tile__name" aria-hidden="true">${esc(g.title)}</span>
      <span class="tile__meta" aria-hidden="true">${g.year}, ${esc(g.genres[0])}</span>
    </button></li>`;
  }

  function render({ animate = true } = {}) {
    const filtered = filterGames(GAMES, state);
    current = state.tab === 'all' ? filtered : filtered.filter(g => store.has(state.tab, g.id));
    $('grid').innerHTML = current.map(tileHTML).join('');
    markLoaded();
    if (animate && booted) enterTiles($('grid').querySelectorAll('.tile'), { fast: true });

    const counts = { all: GAMES.length, fav: store.list('fav').length, own: store.list('own').length, done: store.list('done').length };
    document.querySelectorAll('[data-count]').forEach(el => { el.textContent = counts[el.dataset.count]; });

    const n = current.length;
    countUp($('status'), n, { from: booted ? shown : n, duration: 380, format: v => (v === 1 ? '1 juego' : `${v} juegos`) });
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

  function detailHTML(g) {
    const similar = GAMES.filter(o => o.id !== g.id && o.genres.includes(g.genres[0]))
      .sort((a, b) => b.score - a.score).slice(0, 4);
    const pressed = k => (k === 'compare' ? store.compare().includes(g.id) : store.has(k, g.id));
    return `<button class="icon-btn sheet__close" type="button" data-close aria-label="Cerrar ficha">${ICONS.close}</button>
      <div class="d-hero" style="--c:${g.color}">
        ${COVERS[g.id] ? `<div class="d-hero__bg" aria-hidden="true"><img src="${COVERS[g.id].file}" alt=""></div>` : ''}
        <div class="d-hero__card">${boxHTML(g)}</div>
        <span class="d-hero__score" aria-hidden="true"><b>${g.score}</b>nota</span>
        <button class="d-hero__open" type="button" data-box-toggle aria-pressed="false">${ICONS.box}<span>Abrir la caja</span></button>
      </div>
      <div class="d-info">
      <h2 class="d-title" id="sheetTitle">${esc(g.title)}</h2>
      <p class="d-dev">${esc(g.dev)} para ${g.platform === 'Switch 2' ? 'Switch 2' : 'Switch (también funciona en Switch 2)'}</p>
      <ul class="d-stats">
        <li><b>${g.year}</b><span>Año</span></li>
        <li><b data-to="${g.players}">${g.players}</b><span>${g.players === 1 ? 'Jugador' : 'Jugadores'}</span></li>
        <li><b data-to="${g.hours}" data-fmt="h">~${g.hours} h</b><span>Duración</span></li>
        <li><b data-to="${g.score}">${g.score}</b><span>Nota</span></li>
      </ul>
      <p class="d-blurb">${esc(g.blurb)}</p>
      <div class="d-genres">${g.genres.map(x => `<button class="chip" type="button" data-genre="${esc(x)}" aria-label="Ver juegos de ${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <div class="d-actions">${ACTIONS.map(a => {
        const on = pressed(a.key);
        return `<button class="act" type="button" data-act="${a.key}" aria-pressed="${on}" data-on="${a.on}" data-off="${a.off}">${ICONS[a.key]}<span>${on ? a.on : a.off}</span></button>`;
      }).join('')}</div>
      ${similar.length ? `<section class="d-similar"><h3>Si te gusta, prueba</h3><ul>${similar.map(s => `<li><button type="button" data-open="${s.id}" aria-label="${esc(s.title)}">${coverHTML(s, 'sm')}<span class="n" aria-hidden="true">${esc(s.title)}</span></button></li>`).join('')}</ul></section>` : ''}
      </div>`;
  }

  function openDetail(id, from) {
    const g = byId.get(id);
    if (!g) return;
    openId = id;
    const body = $('sheetBody');
    const wasOpen = sheet.open;
    const fromCover = !wasOpen && from?.closest?.('.tile, .htile')?.querySelector('.gcase, .cover');
    store.set('recent', pushRecent(store.get('recent', []), id));
    body.innerHTML = detailHTML(g);
    body.scrollTop = 0;
    body.querySelector('.d-info').scrollTop = 0;
    markLoaded();
    body.querySelectorAll('.d-stats b[data-to]').forEach((b, i) => setTimeout(() =>
      countUp(b, Number(b.dataset.to), { duration: 700, format: v => (b.dataset.fmt === 'h' ? `~${v} h` : String(v)) }), 220 + i * 60));
    if (!wasOpen) {
      opener = from || document.activeElement;
      sheet.showModal();
      document.dispatchEvent(new Event('click:toplayer'));
      requestAnimationFrame(() => sheet.classList.add('is-open'));
      openWindow(sheet, body.querySelector('.d-hero__card'), fromCover);
      sound.play('open');
    } else {
      sound.play('tick');
    }
    enterSheet(body, { flown: !!fromCover });
    sheet.querySelector('[data-close]').focus({ preventScroll: true });
  }

  let closing = false;
  function closeSheet() {
    if (!sheet.open || closing) return;
    closing = true;
    sheet.classList.remove('is-open');
    sound.play('close');
    const done = () => {
      closing = false; sheet.close(); openId = null; render({ animate: false });
      if (view === 'home') { home.render(); home.focus(); } else restoreFocus();
    };
    closeWindow(sheet, done);
  }
  function restoreFocus() {
    const target = opener && document.contains(opener) ? opener : grid.querySelector(`[data-id="${CSS.escape(opener?.dataset?.id || '')}"]`);
    (target || $('q')).focus({ preventScroll: false });
  }
  sheet.addEventListener('cancel', e => { e.preventDefault(); closeSheet(); });
  sheet.addEventListener('click', e => {
    if (e.target === sheet) return closeSheet(); // clic en el fondo
    if (e.target.closest('[data-close]')) return closeSheet();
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
    if (e.target.closest('[data-box-toggle], .d-hero .box')) toggleBox();
  });

  // La caja de la ficha se abre y se cierra sobre su bisagra.
  function toggleBox() {
    const box = sheet.querySelector('.d-hero .box');
    const btn = sheet.querySelector('[data-box-toggle]');
    if (!box || !btn) return;
    const open = !box.classList.contains('is-open');
    box.classList.toggle('is-open', open);
    btn.setAttribute('aria-pressed', String(open));
    btn.querySelector('span').textContent = open ? 'Cerrar la caja' : 'Abrir la caja';
    sound.play(open ? 'click' : 'close');
  }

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
    const ids = store.compare().filter(id => byId.has(id));
    const fresh = ids.filter(id => !trayIds.includes(id));
    tray.hidden = ids.length === 0;
    document.body.classList.toggle('has-tray', ids.length > 0);
    const slots = [0, 1].map(i => ids[i]
      ? `<div class="tray__slot" title="${esc(byId.get(ids[i]).title)}">${coverHTML(byId.get(ids[i]), 'xs')}</div>`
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
    const [a, b] = store.compare().map(id => byId.get(id)).filter(Boolean);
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
    const row = (label, va, vb, better, fmt = v => v, note = '') => {
      const wa = better && better(va, vb) > 0, wb = better && better(vb, va) > 0;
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
        <tr><th scope="row">Consola</th><td class="txt">${a.platform}</td><td class="txt">${b.platform}</td></tr>
        <tr><th scope="row">Géneros</th><td class="txt">${esc(a.genres.join(', '))}</td><td class="txt">${esc(b.genres.join(', '))}</td></tr>
        <tr><th scope="row">Estudio</th><td class="txt">${esc(a.dev)}</td><td class="txt">${esc(b.dev)}</td></tr>
      </tbody></table>`;
  }

  // ---------- ¿A qué juego? ----------
  async function rollRandom() {
    if (rolling || !current.length) return;
    rolling = true;
    const tiles = [...grid.querySelectorAll('.tile')];
    const pick = Math.floor(Math.random() * tiles.length);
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
      const final = tiles[pick];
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
    openDetail(tiles[pick].dataset.id, tiles[pick]);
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
  const viewFromHash = () => Object.keys(HASH).find(v => HASH[v] === location.hash) || 'home';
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
  window.addEventListener('popstate', () => showView(viewFromHash(), { push: false }));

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
    store, sound,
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

  // ---------- Perfil (aquí irán las cuentas) ----------
  const userBtn = $('userBtn');
  const userTip = $('userTip');
  let tipTimer = 0;
  userBtn.addEventListener('click', () => {
    userTip.hidden = false;
    sound.play('pop');
    if (motionOn()) userTip.animate([{ opacity: 0, transform: 'translateY(-6px) scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { userTip.hidden = true; }, 3600);
  });

  // ---------- Monedas: se ganan tocando los iconos del fondo ----------
  const coinsEl = $('coins');
  const showCoins = n => {
    coinsEl.hidden = n <= 0;
    $('coinsN').textContent = String(n);
    coinsEl.title = `${n} ${n === 1 ? 'moneda' : 'monedas'}: toca los iconos del fondo para ganar más`;
  };
  showCoins(store.get('coins', 0));
  initBackdrop({
    store, sound,
    onCoin(n) {
      showCoins(n);
      if (motionOn()) coinsEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)', offset: 0.35 }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
      if (n % 10 === 0) { burst(coinsEl, { colors: ['#FFC42E', '#FF4554', '#00C3E3'], count: 14 }); setTimeout(() => sound.play('fanfare'), 120); }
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
  window.addEventListener('keydown', e => {
    if (document.body.classList.contains('is-booting') || e.metaKey || e.ctrlKey || e.altKey) return;
    // Las casillas de radio no son escribir: desde ellas, B y Escape siguen volviendo al inicio.
    const typing = e.target.matches('input:not([type="radio"]):not([type="checkbox"]), select, textarea');
    if (e.key === '/' && !typing && !sheet.open && !dlg.open && view === 'catalog') {
      e.preventDefault();
      $('q').focus();
      $('q').select();
    } else if ((e.key === 'r' || e.key === 'R') && !typing && !sheet.open && !dlg.open) {
      bump(document.querySelector('.rbtn--a'), 1.25);
      runApp('random');
    } else if (e.key === 'Escape' && e.target === $('q') && $('q').value) {
      $('q').value = '';
      state.q = '';
      render();
    } else if ((e.key === 'Escape' || e.key === 'Backspace' || e.key === 'b' || e.key === 'B') && !typing && view !== 'home' && !sheet.open && !dlg.open) {
      e.preventDefault();
      showView('home');
    } else if ((e.key === 'a' || e.key === 'A') && !typing && !sheet.open && !dlg.open && document.activeElement?.matches('button')) {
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
    },
  };
}
