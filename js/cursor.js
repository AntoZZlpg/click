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

  let x = -100, y = -100, tx = -100, ty = -100, tilt = 0, seen = false;
  const sticks = [...document.querySelectorAll('[data-stick] .stick__cap')];

  window.addEventListener('pointermove', e => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    tx = e.clientX; ty = e.clientY;
    if (!seen) { x = tx; y = ty; seen = true; hand.classList.add('is-visible'); }
  }, { passive: true });

  // Como el mando de Wii: al entrar en algo pulsable, la mano vibra y suena un tic.
  let over = null, lastTick = 0;
  document.addEventListener('pointerover', e => {
    const el = e.target.closest?.(INTERACTIVE) || null;
    hand.classList.toggle('is-hover', !!el);
    if (!el || el === over) { over = el; return; }
    over = el;
    if (!isReduced()) {
      hand.classList.remove('is-rumble'); void hand.offsetWidth; hand.classList.add('is-rumble');
    }
    const now = performance.now();
    if (now - lastTick > 70) { lastTick = now; sound?.play('hover'); }
  });
  hand.addEventListener('animationend', () => hand.classList.remove('is-rumble'));
  document.addEventListener('mouseleave', () => hand.classList.remove('is-visible'));
  document.addEventListener('mouseenter', () => { if (seen) hand.classList.add('is-visible'); });
  window.addEventListener('pointerdown', () => hand.classList.add('is-down'));
  window.addEventListener('pointerup', () => hand.classList.remove('is-down'));

  function frame() {
    const reduced = isReduced();
    const k = reduced ? 1 : 0.42;
    const dx = tx - x;
    x += dx * k;
    y += (ty - y) * k;
    const target = reduced ? 0 : Math.max(-14, Math.min(14, dx * 0.7));
    tilt += (target - tilt) * 0.2;
    hand.style.transform = `translate3d(${x - HOT_X}px, ${y - HOT_Y}px, 0) rotate(${tilt}deg)`;
    hand.style.transformOrigin = `${HOT_X}px ${HOT_Y}px`;

    for (const cap of sticks) {
      if (!cap.offsetParent) continue;
      const r = cap.parentElement.getBoundingClientRect();
      const vx = tx - (r.left + r.width / 2);
      const vy = ty - (r.top + r.height / 2);
      const d = Math.hypot(vx, vy) || 1;
      const m = Math.min(6, d / 40);
      cap.style.transform = `translate(${(vx / d) * m}px, ${(vy / d) * m}px)`;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
