// Todo el movimiento de la interfaz. Sólo transform y opacity; nada si las animaciones están reducidas.
export const motionOn = () => document.documentElement.dataset.motion !== 'reduced';

export const EASE = {
  out: 'cubic-bezier(0.23, 1, 0.32, 1)',
  inOut: 'cubic-bezier(0.77, 0, 0.175, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  springSoft: 'cubic-bezier(0.22, 1.25, 0.4, 1)',
};

const anim = (el, kf, opts) => (el && motionOn() ? el.animate(kf, { fill: 'backwards', ...opts }) : null);

// ---------- Entrada de la página (tras el arranque) ----------
export function enterPage(sound) {
  if (!motionOn()) return;
  const $$ = s => [...document.querySelectorAll(s)];
  const railL = document.querySelector('.joy--l');
  const railR = document.querySelector('.joy--r');
  const railsShown = railL && railL.offsetParent !== null;
  if (railsShown) {
    anim(railL, [{ transform: 'translateX(-130%) rotate(-6deg)' }, { transform: 'none' }], { duration: 620, easing: EASE.springSoft });
    const r = anim(railR, [{ transform: 'translateX(130%) rotate(6deg)' }, { transform: 'none' }], { duration: 620, easing: EASE.springSoft });
    r?.finished.then(() => sound?.play('click')).catch(() => {});
  }
  anim(document.querySelector('.bar'), [{ transform: 'translateY(-28px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, delay: 80, easing: EASE.out });
  anim(document.querySelector('.hints'), [{ transform: 'translateY(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, delay: 300, easing: EASE.out });
  if (document.body.dataset.view === 'home') { enterHome(); return; }
  anim(document.querySelector('.search'), [{ transform: 'scaleX(0.86)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 620, delay: 160, easing: EASE.springSoft });
  $$('.filters > *').forEach((el, i) =>
    anim(el, [{ transform: 'translateY(16px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, delay: 260 + i * 55, easing: EASE.out }));
  anim(document.querySelector('.tabs-row'), [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 420, easing: 'ease' });
  enterTiles(document.querySelectorAll('.tile'), { delay: 440, step: 38, max: 24 });
}

// ---------- Tarjetas en cascada ----------
// Inicio: las casillas llegan desde la derecha una tras otra y los botones redondos saltan.
export function enterHome({ delay = 260 } = {}) {
  if (!motionOn()) return;
  [...document.querySelectorAll('#homeRow .htile')].slice(0, 8).forEach((t, i) =>
    anim(t, [{ transform: 'translateX(120px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 620, delay: delay + i * 55, easing: EASE.springSoft }));
  anim(document.getElementById('homeTitle'), [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: delay + 300, easing: 'ease' });
  document.querySelectorAll('#homeApps .app-btn').forEach((b, i) =>
    anim(b, [{ transform: 'translateY(26px) scale(0.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 560, delay: delay + 280 + i * 50, easing: EASE.spring }));
}

// Cambio de vista: la que se va hace zoom y se desvanece, la nueva aparece (como al abrir algo en la consola).
export async function switchView(prev, next, swap) {
  const el = v => (v === 'home' ? document.getElementById('home') : v === 'calendar' ? document.getElementById('calendar') : document.querySelector('.main'));
  if (!motionOn()) { swap(); return; }
  const into = next !== 'home';
  const out = el(prev).animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `scale(${into ? 1.06 : 0.96})` }], { duration: 170, easing: EASE.out, fill: 'forwards' });
  await out.finished.catch(() => {});
  swap();
  out.cancel();
  el(next).animate([{ opacity: 0, transform: `scale(${into ? 0.96 : 1.04})` }, { opacity: 1, transform: 'none' }], { duration: 320, easing: EASE.out });
  if (!into) enterHome({ delay: 0 });
}

let revealer = null;
// append: las casillas se añaden a las que ya hay; las que esperaban siguen esperando su turno
export function enterTiles(tiles, { delay = 0, step = 14, max = 18, fast = false, append = false } = {}) {
  if (!motionOn()) return;
  if (!append) { revealer?.disconnect(); revealer = null; }
  const vh = window.innerHeight;
  const now = [], later = [];
  for (const t of tiles) (t.getBoundingClientRect().top < vh ? now : later).push(t);
  now.slice(0, max).forEach((t, i) => {
    anim(t, fast
      ? [{ transform: 'translateY(14px) scale(0.96)', opacity: 0 }, { transform: 'none', opacity: 1 }]
      : [{ transform: 'translateY(38px) scale(0.9) rotate(-2deg)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: fast ? 300 : 640, delay: delay + i * step, easing: fast ? EASE.out : EASE.springSoft });
  });
  // Las de más abajo entran saltando cuando llegan a la pantalla.
  if (!later.length || !('IntersectionObserver' in window)) return;
  revealer ??= new IntersectionObserver(entries => {
    let n = 0;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const t = e.target;
      revealer.unobserve(t);
      t.classList.remove('is-waiting');
      const r = (n % 2 ? 2.5 : -2.5);
      anim(t, [{ transform: `translateY(48px) scale(0.86) rotate(${r}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 640, delay: Math.min(n++, 6) * 60, easing: EASE.springSoft });
    }
  }, { rootMargin: '0px 0px -6% 0px' });
  for (const t of later) { t.classList.add('is-waiting'); revealer.observe(t); }
}

// ---------- Inclinación 3D de las tarjetas siguiendo el ratón ----------
// El ratón puede avisar cientos de veces por segundo (los de juego, hasta 1000): se guarda
// solo la última posición y se aplica una vez por fotograma.
export function initTilt(grid) {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let current = null, glare = null, last = null, raf = 0;
  const reset = frame => { if (!frame) return; frame.classList.remove('is-tilting'); frame.style.transform = ''; };
  function apply() {
    raf = 0;
    const e = last;
    const tile = e.target.closest?.('.tile');
    const frame = tile && grid.contains(tile) ? tile.querySelector('.tile__frame') : null;
    if (frame !== current) { reset(current); current = frame; glare = frame?.querySelector('.cover__glare') ?? null; }
    if (!frame || !motionOn()) return;
    const r = frame.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    frame.classList.add('is-tilting');
    frame.style.transform = `perspective(700px) rotateX(${(0.5 - py) * 16}deg) rotateY(${(px - 0.5) * 16}deg) translateY(-6px) scale(1.04)`;
    // El brillo solo lo usa su capa: cambiarlo en la casilla entera recalculaba toda la caja.
    glare?.style.setProperty('--mx', `${px * 100}%`);
    glare?.style.setProperty('--my', `${py * 100}%`);
  }
  grid.addEventListener('pointermove', e => {
    last = e;
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
  grid.addEventListener('pointerleave', () => {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    reset(current); current = null; glare = null;
  });
}

// ---------- Indicadores deslizantes ----------
export function moveInk(tabs, active, { instant = false } = {}) {
  const ink = tabs.querySelector('.tabs__ink');
  if (!ink || !active) return;
  if (instant) ink.style.transition = 'none';
  ink.style.width = `${active.offsetWidth - 24}px`;
  ink.style.transform = `translateX(${active.offsetLeft + 12}px)`;
  if (instant) { void ink.offsetWidth; ink.style.transition = ''; }
}

export function moveThumb(fieldset, { instant = false } = {}) {
  const thumb = fieldset.querySelector('.seg__thumb');
  const span = fieldset.querySelector('input:checked + span');
  if (!thumb || !span) return;
  if (instant) thumb.style.transition = 'none';
  // Medido contra el fieldset: offsetLeft sería relativo al <label>.
  const f = fieldset.getBoundingClientRect();
  const r = span.getBoundingClientRect();
  thumb.style.width = `${r.width}px`;
  thumb.style.height = `${r.height}px`;
  thumb.style.transform = `translate(${r.left - f.left}px, ${r.top - f.top}px)`;
  thumb.classList.add('is-ready');
  if (instant) { void thumb.offsetWidth; thumb.style.transition = ''; }
}

// ---------- Números que cuentan ----------
export function countUp(el, to, { from = 0, duration = 650, format = v => String(v) } = {}) {
  if (!motionOn() || from === to) { el.textContent = format(to); return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / duration);
    const e = 1 - (1 - k) ** 4;
    el.textContent = format(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- Ficha: la caja se abre ----------
// Entrada de la hoja impresa de la tapa: la portada y luego cada parte, en cascada.
export function enterSheet(body, { delay = 0 } = {}) {
  if (!motionOn()) return;
  anim(body.querySelector('.d-art'), [{ opacity: 0, transform: 'scale(1.06)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay, easing: EASE.out });
  [...body.querySelectorAll('.d-title, .d-dev, .d-stats, .d-blurb, .d-genres, .act, .d-similar li')].forEach((el, i) =>
    anim(el, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: delay + 70 + Math.min(i, 14) * 28, easing: EASE.out }));
}

/**
 * Abre la ficha como una caja de juego: la caja cerrada vuela desde su casilla
 * hasta la bandeja y la tapa gira sobre la bisagra hasta quedar a la izquierda,
 * donde está la hoja con la información. En el móvil la tapa gira y se desvanece.
 * Devuelve cuántos ms tarda en verse la hoja, para empezar a contar los números.
 */
export function openCase(win, ocase, frontHTML, fromCover, onUnlatch) {
  if (!motionOn() || !ocase) return 0;
  const desk = !matchMedia('(max-width: 720px)').matches;
  anim(win, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease' });

  const flap = document.createElement('div');
  flap.className = 'ocase__flap';
  flap.setAttribute('aria-hidden', 'true');
  flap.innerHTML = `<div class="ocase__leaf"><div class="ocase__front">${frontHTML}</div><div class="ocase__back"></div></div>`;
  ocase.appendChild(flap);
  const leaf = flap.firstElementChild;

  // 1. La caja cerrada llega volando desde su casilla (o aparece en su sitio).
  const FLY = 380;
  const r1 = fromCover?.getBoundingClientRect();
  const r2 = flap.getBoundingClientRect();
  if (r1?.width && r2.width) {
    const dx = r1.left + r1.width / 2 - (r2.left + r2.width / 2);
    const dy = r1.top + r1.height / 2 - (r2.top + r2.height / 2);
    fromCover.style.visibility = 'hidden';
    const a = flap.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${r1.width / r2.width}) rotate(-3deg)` }, { transform: 'none' }], { duration: FLY, easing: EASE.out });
    const show = () => { fromCover.style.visibility = ''; };
    a.finished.then(show, show);
  } else {
    flap.animate([{ transform: 'translateY(24px) scale(0.92)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: FLY, easing: EASE.out });
  }

  // 2. La tapa se abre sobre la bisagra.
  const TURN = desk ? 640 : 480;
  const turn = leaf.animate(desk
    ? [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }]
    : [{ transform: 'rotateY(0deg)', opacity: 1 }, { transform: 'rotateY(-60deg)', opacity: 1, offset: 0.45 }, { transform: 'rotateY(-120deg)', opacity: 0 }],
  { duration: TURN, delay: FLY, easing: 'cubic-bezier(0.55, 0, 0.25, 1)', fill: 'forwards' });
  const t = setTimeout(() => onUnlatch?.(), FLY);
  const end = () => { clearTimeout(t); flap.remove(); };
  turn.finished.then(end, end);

  // La tapa (con la hoja) solo existe cuando la caja se abre: en el escritorio
  // aparece cuando la tapa pasa de 90°, y queda debajo de su cara interior.
  // Antes, solo se ve la mitad de la bandeja, tapada por la caja cerrada.
  const hide = desk ? FLY + TURN * 0.5 : FLY;
  ocase.querySelectorAll('.ocase__lid, .ocase__hinge, .ocase__shell--l, .ocase__shadow').forEach(el =>
    el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.999 }, { opacity: 1 }], { duration: hide }));
  // La bandeja está debajo de la caja cerrada: no se ve hasta que la caja llega.
  ocase.querySelectorAll('.ocase__shell--r, .ocase__tray').forEach(el =>
    el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.999 }, { opacity: 1 }], { duration: FLY }));

  // 3. El cartucho asoma un poco al levantarse la tapa y la pegatina de la nota salta.
  anim(ocase.querySelector('.gcard'), [{ transform: 'none' }, { transform: 'translateY(-6%)' }, { transform: 'none' }], { duration: 520, delay: FLY + TURN * 0.3, easing: EASE.out });
  anim(ocase.querySelector('.ocase__score'), [{ transform: 'scale(0) rotate(-40deg)' }, { transform: 'rotate(-8deg)' }], { duration: 520, delay: FLY + TURN * 0.55, easing: EASE.spring });

  // La hoja aparece justo cuando la tapa se posa (su cara interior es la hoja vacía).
  const content = desk ? FLY + TURN - 20 : FLY + 160;
  enterSheet(ocase, { delay: content });
  return content;
}

// Con la caja ya abierta, otro juego: el cartucho nuevo entra en la ranura.
export function swapCard(card) {
  anim(card, [{ transform: 'translateY(-130%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: EASE.springSoft });
}

export function closeWindow(win, done) {
  if (!motionOn()) { done(); return; }
  const a = win.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(10px) scale(0.96)' }], { duration: 200, easing: EASE.out, fill: 'forwards' });
  const end = () => { done(); a.cancel(); };
  a.finished.then(end, end);
}

// ---------- Estallido de partículas ----------
export function burst(host, { colors = ['#FF4554', '#00C3E3', '#FFD23F'], count = 12, x = null, y = null } = {}) {
  if (!motionOn() || !host) return;
  const r = host.getBoundingClientRect();
  const layer = document.createElement('span');
  layer.className = 'burst';
  layer.style.left = `${x ?? r.width / 2}px`;
  layer.style.top = `${y ?? r.height / 2}px`;
  host.appendChild(layer);
  const anims = Array.from({ length: count }, (_, i) => {
    const p = document.createElement('i');
    if (i % 3 === 0) p.className = 'star';
    p.style.background = colors[i % colors.length];
    layer.appendChild(p);
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    const d = 40 + Math.random() * 38;
    return p.animate([
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(0.2) rotate(${i % 3 === 0 ? 180 : 0}deg)`, opacity: 0 },
    ], { duration: 560 + Math.random() * 200, easing: EASE.out, fill: 'forwards' });
  });
  Promise.all(anims.map(a => a.finished)).then(() => layer.remove()).catch(() => layer.remove());
}

// ---------- Pequeños golpes ----------
export const bump = (el, scale = 1.08) => anim(el, [{ transform: 'scale(1)' }, { transform: `scale(${scale})` }, { transform: 'scale(1)' }], { duration: 260, easing: EASE.out });
export const pop = el => anim(el, [{ transform: 'scale(0.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: EASE.spring });
export const rise = el => anim(el, [{ transform: 'translateY(18px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: EASE.out });
export const win = el => anim(el, [
  { transform: 'scale(1)' }, { transform: 'scale(1.16) rotate(-3deg)', offset: 0.35 }, { transform: 'scale(0.97) rotate(1deg)', offset: 0.7 }, { transform: 'none' },
], { duration: 620, easing: 'ease-out' });

// ---------- Cambio de tema con un círculo que crece desde el botón ----------
export function themeReveal(button, apply) {
  if (!document.startViewTransition || !motionOn()) { apply(); return; }
  const r = button.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const t = document.startViewTransition(apply);
  t.ready.then(() => document.documentElement.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] },
    { duration: 560, easing: EASE.inOut, pseudoElement: '::view-transition-new(root)' },
  )).catch(() => {});
}
