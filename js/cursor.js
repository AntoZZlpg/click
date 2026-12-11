// Cursor de mano: sigue al ratón con un poco de inercia y se inclina según la velocidad.
// Los sticks de los mandos laterales miran hacia el cursor.
const HOT_X = 23 * (46 / 60); // punta del dedo en px (svg 60x60 dibujado a 46x46)
const HOT_Y = 1 * (46 / 60);
const INTERACTIVE = 'a, button, select, input, label, [role="tab"], [data-hover]';

export function initCursor({ sound } = {}) {
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  if (!fine.matches) return;
  const isReduced = () => document.documentElement.dataset.motion === 'reduced';
  const hand = document.getElementById('hand');
  const root = document.documentElement;
  root.classList.add('has-hand');
  // El cursor vive en la capa superior para quedar por encima de los diálogos modales.
  const raise = () => { try { if (hand.matches(':popover-open')) hand.hidePopover(); hand.showPopover(); } catch { /* sin popover: queda como capa fija */ } };
  raise();
  document.addEventListener('click:toplayer', raise);

  let x = -100, y = -100, tx = -100, ty = -100, tilt = 0, seen = false, raf = 0, aimed = true;
  const sticks = [...document.querySelectorAll('[data-stick] .stick__cap')];
  // El origen del giro no cambia: se pone una vez, no en cada fotograma.
  hand.style.transformOrigin = `${HOT_X}px ${HOT_Y}px`;
  // Centro de cada stick visible. Los mandos laterales están fijos en pantalla, así que se
  // miden como mucho dos veces por segundo (y de nuevo si cambia la ventana o se mueve la página),
  // en vez de en cada fotograma. Así también se corrige si se midieron mientras entraban.
  let centers = null, measuredAt = 0;
  const measure = () => sticks.filter(cap => cap.offsetParent).map(cap => {
    const r = cap.parentElement.getBoundingClientRect();
    return { cap, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  });
  const forget = () => { centers = null; };
  window.addEventListener('resize', forget, { passive: true });
  window.addEventListener('scroll', forget, { passive: true });

  // Solo hay fotogramas mientras la mano se mueve: quieta, no gasta nada.
  const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

  window.addEventListener('pointermove', e => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    tx = e.clientX; ty = e.clientY;
    if (!seen) { x = tx; y = ty; seen = true; hand.classList.add('is-visible'); }
    aimed = false;
    wake();
  }, { passive: true });

  // Como el mando de Wii: al entrar en algo pulsable, la mano vibra y suena un tic.
  let over = null, lastTick = 0;
  document.addEventListener('pointerover', e => {
    const el = e.target.closest?.(INTERACTIVE) || null;
    hand.classList.toggle('is-hover', !!el);
    if (!el || el === over) { over = el; return; }
    over = el;
    if (!isReduced()) rumble();
    const now = performance.now();
    if (now - lastTick > 70) { lastTick = now; sound?.play('hover'); }
  });
  document.addEventListener('mouseleave', () => hand.classList.remove('is-visible'));
  document.addEventListener('mouseenter', () => { if (seen) hand.classList.add('is-visible'); });
  window.addEventListener('pointerdown', () => hand.classList.add('is-down'));
  window.addEventListener('pointerup', () => hand.classList.remove('is-down'));

  // La vibración, sin forzar al navegador a recalcular la página para reiniciarla.
  let shake = null;
  function rumble() {
    const svg = hand.firstElementChild;
    if (!svg?.animate) return;
    shake?.cancel();
    shake = svg.animate([{ translate: '0 0' }, { translate: '-1.5px 0.5px' }, { translate: '1.5px -0.5px' }, { translate: '-1px 0' }, { translate: '0 0' }], { duration: 150, easing: 'linear' });
  }

  // Los sticks miran al ratón (sin inercia, como antes): se mueven solo cuando él se mueve.
  function aimSticks() {
    if (!sticks.length) return;
    const now = performance.now();
    if (!centers || now - measuredAt > 500) { centers = measure(); measuredAt = now; }
    for (const { cap, cx, cy } of centers) {
      const vx = tx - cx;
      const vy = ty - cy;
      const d = Math.hypot(vx, vy) || 1;
      const m = Math.min(6, d / 40);
      cap.style.transform = `translate(${(vx / d) * m}px, ${(vy / d) * m}px)`;
    }
  }

  function frame() {
    raf = 0;
    // Los sticks, una vez por fotograma y solo si el ratón se ha movido (no en cada aviso del ratón).
    if (!aimed) { aimed = true; aimSticks(); }
    const reduced = isReduced();
    const k = reduced ? 1 : 0.42;
    const dx = tx - x;
    x += dx * k;
    y += (ty - y) * k;
    const target = reduced ? 0 : Math.max(-14, Math.min(14, dx * 0.7));
    tilt += (target - tilt) * 0.2;
    const settled = Math.abs(tx - x) < 0.1 && Math.abs(ty - y) < 0.1 && Math.abs(tilt) < 0.05;
    if (settled) { x = tx; y = ty; tilt = 0; }
    hand.style.transform = `translate3d(${x - HOT_X}px, ${y - HOT_Y}px, 0) rotate(${tilt}deg)`;
    if (!settled) wake();
  }
}
