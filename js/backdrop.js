// Fondo vivo: iconos de mando y de videojuego que suben despacio por detrás de la página.
// Son dibujos propios (estrellas, corazones, monedas, crucetas…), sin personajes ni logotipos.
// Si tocas uno en un hueco libre, explota y te da una moneda.
import { motionOn, EASE } from './motion.js';

export const SKY_ICONS = {
  star: '<svg viewBox="0 0 24 24"><path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20.6s-8-4.8-8-10.6a4.4 4.4 0 0 1 8-2.6 4.4 4.4 0 0 1 8 2.6c0 5.8-8 10.6-8 10.6z" fill="currentColor"/><path d="M7.2 8.6a2 2 0 0 1 2-1.4" stroke="#fff" stroke-width="1.6" stroke-linecap="round" fill="none" opacity=".6"/></svg>',
  coin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="currentColor"/><circle cx="12" cy="12" r="7" fill="none" stroke="#fff" stroke-width="1.2" opacity=".45"/><rect x="10.6" y="7" width="2.8" height="10" rx="1.4" fill="#fff" opacity=".6"/></svg>',
  dpad: '<svg viewBox="0 0 24 24"><path d="M9.5 3h5a1 1 0 0 1 1 1v5.5H20a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-4.5V20a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5.5H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h4.5V4a1 1 0 0 1 1-1z" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="#fff" opacity=".45"/></svg>',
  buttons: '<svg viewBox="0 0 24 24"><g fill="currentColor"><circle cx="12" cy="5" r="3.3"/><circle cx="19" cy="12" r="3.3"/><circle cx="12" cy="19" r="3.3"/><circle cx="5" cy="12" r="3.3"/></g></svg>',
  pads: '<svg viewBox="0 0 24 24"><rect x="3.5" y="2.5" width="7.5" height="19" rx="3.75" fill="currentColor"/><rect x="13" y="2.5" width="7.5" height="19" rx="3.75" fill="currentColor" opacity=".6"/><circle cx="7.25" cy="8" r="1.7" fill="#fff" opacity=".5"/><circle cx="16.75" cy="15" r="1.7" fill="#fff" opacity=".6"/></svg>',
  card: '<svg viewBox="0 0 24 24"><path d="M7 2.5h7.6L19 6.9V19a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 19V5a2.5 2.5 0 0 1 2-2.5z" fill="currentColor"/><rect x="8" y="8.5" width="8" height="8" rx="1.4" fill="#fff" opacity=".45"/></svg>',
  pad: '<svg viewBox="0 0 24 24"><path d="M7.2 7h9.6a5 5 0 0 1 4.8 6.3l-1.1 4a2.3 2.3 0 0 1-3.9 1L14.8 16H9.2l-1.8 2.3a2.3 2.3 0 0 1-3.9-1l-1.1-4A5 5 0 0 1 7.2 7z" fill="currentColor"/><g fill="#fff" opacity=".55"><rect x="6" y="10.6" width="4.4" height="1.6" rx=".8"/><rect x="7.4" y="9.2" width="1.6" height="4.4" rx=".8"/><circle cx="16" cy="10.4" r="1.1"/><circle cx="17.8" cy="12.4" r="1.1"/></g></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 1.8l2.4 7.8 7.8 2.4-7.8 2.4L12 22.2l-2.4-7.8L1.8 12l7.8-2.4z" fill="currentColor"/></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M9 17.5V6.2l11-2.6v11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><ellipse cx="6.4" cy="17.6" rx="3.2" ry="2.6" fill="currentColor"/><ellipse cx="17.4" cy="14.8" rx="3.2" ry="2.6" fill="currentColor"/></svg>',
};
export const ICON_KINDS = Object.keys(SKY_ICONS);
const COLORS = ['#FF4554', '#00C3E3', '#FFC42E', '#2DB55D', '#7A5CFA'];

/** Reparte n iconos en carriles para que no se amontonen. `rand` devuelve [0, 1). */
export function skyLayout(n, rand = Math.random) {
  const lane = 100 / n;
  const start = Math.floor(rand() * ICON_KINDS.length);
  return Array.from({ length: n }, (_, i) => {
    const duration = 26 + rand() * 34;
    return {
      kind: ICON_KINDS[(start + i * 3) % ICON_KINDS.length],
      color: COLORS[(i * 2 + start) % COLORS.length],
      x: +(lane * (i + 0.2 + rand() * 0.6)).toFixed(2),
      y: +(4 + rand() * 88).toFixed(2),
      size: Math.round(22 + rand() * 34),
      duration: +duration.toFixed(1),
      delay: -+(rand() * duration).toFixed(1),
      spin: Math.round((rand() - 0.5) * 240),
      sway: +(5 + rand() * 5).toFixed(1),
    };
  });
}

// Zonas que tapan el fondo o que ya responden a clics: ahí no se revientan iconos.
const BUSY = 'button, a, input, select, textarea, label, summary, dialog, [role="button"], .tile, .gcase, .htile, .rail, .search, .tray, .vs, .avatar__tip, .coins';

export function initBackdrop({ store, sound, onCoin = () => {} }) {
  const sky = document.createElement('div');
  sky.className = 'sky';
  sky.setAttribute('aria-hidden', 'true');
  const n = Math.round(Math.min(16, Math.max(8, innerWidth / 90)));
  sky.innerHTML = skyLayout(n).map(it => `<i class="sky__it" style="--x:${it.x}%;--y:${it.y}vh;--s:${it.size}px;--d:${it.duration}s;--delay:${it.delay}s;--spin:${it.spin}deg;--sway:${it.sway}s;--c:${it.color}">${SKY_ICONS[it.kind]}</i>`).join('');
  document.body.prepend(sky);

  function respawn(el) {
    if (motionOn()) {
      // Vuelve a salir por abajo, desde el principio de su recorrido.
      el.style.setProperty('--delay', '0s');
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = '';
    } else {
      el.style.setProperty('--y', `${(4 + Math.random() * 88).toFixed(2)}vh`);
    }
    el.classList.remove('is-pop');
  }

  function pop(el, x, y) {
    if (el.classList.contains('is-pop')) return;
    el.classList.add('is-pop');
    const coins = store.get('coins', 0) + 1;
    store.set('coins', coins);
    sound.play('coin');
    const plus = document.createElement('span');
    plus.className = 'coin-plus';
    plus.textContent = '+1';
    plus.style.left = `${x}px`;
    plus.style.top = `${y}px`;
    document.body.appendChild(plus);
    if (motionOn()) {
      plus.animate([{ opacity: 0, transform: 'translate(-50%, -20%) scale(0.7)' }, { opacity: 1, transform: 'translate(-50%, -90%) scale(1.1)', offset: 0.3 }, { opacity: 0, transform: 'translate(-50%, -190%) scale(1)' }], { duration: 720, easing: EASE.out })
        .finished.then(() => plus.remove(), () => plus.remove());
      el.firstElementChild.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 260, easing: EASE.out })
        .finished.then(() => respawn(el), () => respawn(el));
    } else {
      setTimeout(() => plus.remove(), 600);
      respawn(el);
    }
    onCoin(coins);
  }

  document.addEventListener('click', e => {
    if (e.button !== 0 || e.target.closest?.(BUSY) || document.querySelector('dialog[open]')) return;
    const { clientX: x, clientY: y } = e;
    for (const el of sky.children) {
      const r = el.getBoundingClientRect();
      if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) { pop(el, x, y); return; }
    }
  });

  return { el: sky };
}
