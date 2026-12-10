// Calendario de próximos lanzamientos: cuenta atrás del siguiente juego, meses con
// sus fechas y una lista "Los espero" que se guarda en el navegador.
import { RELEASES, UPDATED, SOURCES } from './releases.js';
import { caseHTML, esc } from './cover.js';
import { motionOn, moveThumb, EASE, burst } from './motion.js';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// Enteros: «mar» bajo el mes «Diciembre» se confundía con marzo.
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const cap = s => s[0].toUpperCase() + s.slice(1);
const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const parse = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d || 1); };

/** Días de calendario que faltan desde hoy (0 = hoy, negativo = ya salió). */
export function daysUntil(iso, today = new Date()) {
  return Math.round((parse(iso) - dayStart(today)) / 86400000);
}

export function countdown(days) {
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  return `En ${days} días`;
}

const exact = r => /^\d{4}-\d{2}-\d{2}$/.test(r.date || '');
const monthOnly = r => /^\d{4}-\d{2}$/.test(r.date || '');

/** Próximos lanzamientos: el siguiente, los meses con fecha y los que aún no la tienen. */
export function planCalendar(releases, today = new Date()) {
  const t = dayStart(today);
  const thisMonth = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
  const live = releases.filter(r =>
    exact(r) ? daysUntil(r.date, t) >= 0 : monthOnly(r) ? r.date >= thisMonth : true);
  const dated = live.filter(r => r.date)
    .sort((a, b) => (a.date.slice(0, 7) === b.date.slice(0, 7)
      ? (monthOnly(a) - monthOnly(b)) || a.date.localeCompare(b.date)
      : a.date.localeCompare(b.date)));
  const months = [];
  for (const r of dated) {
    const key = r.date.slice(0, 7);
    let m = months.at(-1);
    if (!m || m.key !== key) {
      const [y, mo] = key.split('-').map(Number);
      m = { key, label: `${cap(MONTHS[mo - 1])} de ${y}`, items: [] };
      months.push(m);
    }
    m.items.push(r);
  }
  return {
    next: dated.find(exact) || null,
    months,
    later: live.filter(r => !r.date).sort((a, b) => a.sort.localeCompare(b.sort)),
  };
}

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.5 6 .7-4.4 4.1 1.2 5.9L12 16.5l-5.4 2.9 1.2-5.9L3.4 9.4l6-.7z" fill="currentColor"/></svg>';

function longDate(iso) {
  const d = parse(iso);
  return `${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;
}

export function initCalendar({ store, sound }) {
  const root = document.getElementById('calendar');
  const nextEl = document.getElementById('calNext');
  const listEl = document.getElementById('calList');
  const seg = root.querySelector('.seg');
  let filter = 'all';

  const wishes = () => store.list('wish');
  const wishBtn = r => {
    const on = wishes().includes(r.id);
    return `<button class="rel__wish" type="button" data-wish="${r.id}" aria-pressed="${on}" aria-label="Lo espero: ${esc(r.title)}" title="Lo espero">${STAR}</button>`;
  };

  function row(r, today) {
    let date;
    let count = '';
    if (exact(r)) {
      const d = parse(r.date);
      const n = daysUntil(r.date, today);
      date = `<time class="rel__date" datetime="${r.date}"><b>${d.getDate()}</b><span>${DAYS[d.getDay()]}</span></time>`;
      count = `<span class="rel__count${n <= 7 ? ' is-soon' : ''}">${countdown(n)}</span>`;
    } else if (r.date) {
      date = `<time class="rel__date" datetime="${r.date}"><b>–</b><span>sin día</span></time>`;
    } else {
      date = `<span class="rel__date rel__date--tbd"><span>${esc(r.window)}</span></span>`;
    }
    return `<li class="rel${r.hot ? ' rel--hot' : ''}">
      ${date}
      <span class="rel__case">${caseHTML(r, 'xs')}</span>
      <span class="rel__info"><span class="rel__title">${esc(r.title)}</span>
        <span class="rel__by">${esc(r.by)}${r.note ? ` · ${esc(r.note)}` : ''}</span></span>
      ${count}
      ${wishBtn(r)}
    </li>`;
  }

  function render() {
    const today = new Date();
    const wish = new Set(wishes());
    const keep = r => (filter === 'hot' ? r.hot : filter === 'wish' ? wish.has(r.id) : true);
    const plan = planCalendar(RELEASES, today);
    root.querySelector('[data-calf="wish"] + span .n').textContent = String(wish.size);

    const n = plan.next;
    nextEl.innerHTML = n ? `<div class="cal-next__case">${caseHTML(n, 'sm')}</div>
      <div class="cal-next__info">
        <p class="cal-next__kicker">Lo siguiente que sale</p>
        <h2 class="cal-next__title">${esc(n.title)}</h2>
        <p class="cal-next__by">${esc(n.by)}</p>
        <p class="cal-next__when"><b>${countdown(daysUntil(n.date, today))}</b> <span>${longDate(n.date)}</span></p>
      </div>` : '';
    nextEl.hidden = !n || filter !== 'all';

    const months = plan.months.map(m => ({ ...m, items: m.items.filter(keep) })).filter(m => m.items.length);
    const later = plan.later.filter(keep);
    listEl.innerHTML = months.map(m => `<section class="cal__month" aria-label="${m.label}">
        <h3 class="cal__mhead">${m.label}</h3>
        <ol class="cal__rows">${m.items.map(r => row(r, today)).join('')}</ol></section>`).join('')
      + (later.length ? `<section class="cal__month" aria-label="Sin fecha exacta">
        <h3 class="cal__mhead">Sin fecha exacta</h3>
        <ol class="cal__rows">${later.map(r => row(r, today)).join('')}</ol></section>` : '')
      + (!months.length && !later.length ? `<p class="cal__empty">${filter === 'wish'
        ? 'Aún no esperas ningún juego. Pulsa la estrella de los que quieras seguir.'
        : 'No hay lanzamientos en esta lista.'}</p>` : '');
  }

  function enter() {
    if (!motionOn()) return;
    [nextEl, ...listEl.querySelectorAll('.rel')].slice(0, 14).forEach((el, i) => el.animate(
      [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }],
      { duration: 380, delay: 40 + i * 35, easing: EASE.out, fill: 'backwards' }));
  }

  seg.addEventListener('change', e => {
    filter = e.target.value;
    sound.play('tick');
    moveThumb(seg);
    render();
    enter();
  });

  listEl.addEventListener('click', e => {
    const b = e.target.closest('[data-wish]');
    if (!b) return;
    const on = store.toggle('wish', b.dataset.wish);
    b.setAttribute('aria-pressed', String(on));
    sound.play(on ? 'pop' : 'tick');
    if (on) burst(b, { colors: ['#FFC42E', '#FF4554', '#00C3E3'], count: 10 });
    root.querySelector('[data-calf="wish"] + span .n').textContent = String(wishes().length);
    if (filter === 'wish' && !on) render();
  });

  root.querySelector('.cal__src').innerHTML = `Revisado el ${longDate(UPDATED)}. Las fechas pueden cambiar. Fuentes: `
    + SOURCES.map(s => `<a href="${s.url}" target="_blank" rel="noopener">${esc(s.name)}</a>`).join(', ') + '.';

  render();
  return {
    render,
    show() { render(); moveThumb(seg, { instant: true }); enter(); root.querySelector('h1')?.focus({ preventScroll: true }); },
  };
}
