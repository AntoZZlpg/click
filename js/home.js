// Menú de inicio al estilo de una consola: una fila de juegos grandes, botones redondos debajo
// y el nombre del juego seleccionado encima. Los juegos que abres pasan al principio de la fila.
import { caseHTML, esc } from './cover.js';
import { motionOn, EASE } from './motion.js';

const ROW = 12;
const ALL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><rect x="3" y="3" width="5" height="5" rx="1.5"/><rect x="9.5" y="3" width="5" height="5" rx="1.5"/><rect x="16" y="3" width="5" height="5" rx="1.5"/><rect x="3" y="9.5" width="5" height="5" rx="1.5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1.5"/><rect x="16" y="9.5" width="5" height="5" rx="1.5"/><rect x="3" y="16" width="5" height="5" rx="1.5"/><rect x="9.5" y="16" width="5" height="5" rx="1.5"/><rect x="16" y="16" width="5" height="5" rx="1.5"/></g></svg>';

/** Juegos de la fila: primero los abiertos hace poco, luego los destacados del catálogo. */
export function rowGames(recent = [], featured = []) {
  const seen = new Set();
  const out = [];
  for (const g of [...recent, ...featured]) {
    if (out.length >= ROW) break;
    if (g && !seen.has(g.id)) { seen.add(g.id); out.push(g); }
  }
  return out;
}

/** Añade un juego al principio de los recientes. */
export function pushRecent(recent, id) {
  return [id, ...recent.filter(x => x !== id)].slice(0, ROW);
}

export function initHome({ store, sound, catalog, total = () => '', actions }) {
  const row = document.getElementById('homeRow');
  const title = document.getElementById('homeTitle');
  const stage = row.parentElement;
  const apps = [...document.querySelectorAll('#homeApps .app-btn')];
  let tiles = [];
  let sel = 0;

  let names = new Map();
  let featured = null;
  let seq = 0;
  let busy = false;      // la fila se está pintando (los datos llegan después)
  let wantFocus = false; // alguien pidió el foco mientras tanto

  async function render({ select = 0 } = {}) {
    const my = ++seq;
    busy = true;
    featured ??= catalog.featured(ROW).catch(() => []);
    const [recent, top] = await Promise.all([catalog.many(store.get('recent', [])).catch(() => []), featured]);
    if (my !== seq) return;
    const games = rowGames(recent, top);
    names = new Map(games.map(g => [g.id, g.title]));
    const n = total();
    row.innerHTML = games.map(g => `<li><button class="htile" type="button" data-id="${esc(g.id)}" aria-label="${esc(g.title)}" tabindex="-1">
        <span class="htile__frame">${caseHTML(g, 'sm')}</span></button></li>`).join('')
      + `<li><button class="htile htile--all" type="button" data-id="all" aria-label="Todos los juegos${n ? ` (${n})` : ''}" tabindex="-1">
        <span class="htile__frame">${ALL_ICON}<span class="htile__all">Todos los juegos</span></span></button></li>`;
    tiles = [...row.querySelectorAll('.htile')];
    row.scrollLeft = 0;
    pick(Math.min(select, tiles.length - 1), { quiet: true, instant: true });
    busy = false;
    if (wantFocus) { wantFocus = false; pick(sel, { focus: true, quiet: true }); }
  }

  const nameOf = t => (t.dataset.id === 'all' ? 'Todos los juegos' : names.get(t.dataset.id) || '');

  function placeTitle() {
    const t = tiles[sel];
    if (!t) return;
    // Posición de maqueta (sin transformaciones): no se deja engañar por la animación de entrada.
    const s = { width: stage.clientWidth };
    const r = { left: t.offsetLeft - row.scrollLeft };
    // El título sigue a la casilla elegida sin salirse por los bordes de la fila.
    const pad = parseFloat(getComputedStyle(row).paddingLeft) || 0;
    const max = Math.max(pad, s.width - pad - title.offsetWidth);
    title.style.transform = `translateX(${Math.max(pad, Math.min(max, r.left))}px)`;
  }

  function pick(i, { focus = false, quiet = false, instant = false, scroll = true } = {}) {
    if (i < 0 || i >= tiles.length) return;
    const changed = i !== sel || !tiles[i].classList.contains('is-sel');
    tiles.forEach((t, k) => { t.classList.toggle('is-sel', k === i); t.tabIndex = k === i ? 0 : -1; });
    sel = i;
    const t = tiles[i];
    title.textContent = nameOf(t);
    if (focus) t.focus({ preventScroll: true });
    const behavior = instant || !motionOn() ? 'auto' : 'smooth';
    // Deja ver un trozo de la siguiente casilla, como en la consola.
    const pad = Math.min(160, row.clientWidth * 0.12);
    const left = t.offsetLeft - row.offsetLeft;
    if (!scroll) { /* el ratón no mueve la fila bajo el cursor */ }
    else if (left < row.scrollLeft + pad) row.scrollTo({ left: Math.max(0, left - pad), behavior });
    else if (left + t.offsetWidth > row.scrollLeft + row.clientWidth - pad) row.scrollTo({ left: left + t.offsetWidth - row.clientWidth + pad, behavior });
    placeTitle();
    if (changed && !quiet) {
      sound.play('tick');
      if (motionOn()) {
        t.animate([{ transform: 'scale(0.94)' }, { transform: 'scale(1.03)', offset: 0.6 }, { transform: 'none' }], { duration: 260, easing: EASE.out });
        title.animate([{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { duration: 200, easing: EASE.out });
      }
    }
  }

  row.addEventListener('scroll', placeTitle, { passive: true });
  window.addEventListener('resize', placeTitle);

  // Ratón: pasar por encima selecciona; la rueda mueve la fila en horizontal.
  // Solo cuenta el movimiento real: al redibujar la fila bajo un ratón quieto no se cambia la selección.
  row.addEventListener('pointermove', e => {
    const t = e.target.closest('.htile');
    if (!t || e.pointerType !== 'mouse' || (e.movementX === 0 && e.movementY === 0)) return;
    const i = tiles.indexOf(t);
    if (i !== sel) pick(i, { focus: true, scroll: false });
  });
  row.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    e.preventDefault();
    row.scrollLeft += e.deltaY;
  }, { passive: false });

  row.addEventListener('click', e => {
    const t = e.target.closest('.htile');
    if (!t) return;
    pick(tiles.indexOf(t), { quiet: true, scroll: false });
    if (t.dataset.id === 'all') actions.catalog('all');
    else actions.open(t.dataset.id, t);
  });

  row.addEventListener('keydown', e => {
    const k = { ArrowRight: sel + 1, ArrowLeft: sel - 1, Home: 0, End: tiles.length - 1 }[e.key];
    if (k !== undefined) { e.preventDefault(); pick(Math.max(0, Math.min(tiles.length - 1, k)), { focus: true }); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); focusApp(Math.round(sel / Math.max(1, tiles.length - 1) * (apps.length - 1))); }
  });

  // ---------- Botones redondos ----------
  function focusApp(i) {
    const b = apps[Math.max(0, Math.min(apps.length - 1, i))];
    apps.forEach(a => { a.tabIndex = a === b ? 0 : -1; });
    b.focus();
    sound.play('tick');
  }
  apps.forEach((b, i) => {
    b.tabIndex = i === 0 ? 0 : -1;
    b.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); focusApp(i + (e.key === 'ArrowRight' ? 1 : -1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); pick(sel, { focus: true, quiet: true }); sound.play('tick'); }
    });
    b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { apps.forEach(a => { a.tabIndex = a === b ? 0 : -1; }); b.focus({ preventScroll: true }); } });
    b.addEventListener('click', () => {
      if (motionOn()) b.animate([{ transform: 'scale(0.86)' }, { transform: 'scale(1.06)', offset: 0.6 }, { transform: 'none' }], { duration: 300, easing: EASE.out });
      actions.app(b.dataset.app, b);
    });
  });

  return {
    render,
    focus() { if (busy) wantFocus = true; else pick(sel, { focus: true, quiet: true }); },
    get selected() { return tiles[sel]?.dataset.id; },
  };
}
