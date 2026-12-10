// Portadas: la carátula real cuando la hay; si no, una portada diseñada
// con el color del juego, un motivo geométrico y tipografía.
import { COVERS } from './covers.js';
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function coverTitle(title) {
  const i = title.indexOf(':');
  if (i === -1) return { kicker: '', main: title };
  return { kicker: title.slice(0, i).trim(), main: title.slice(i + 1).trim() };
}

// Texto oscuro o blanco según la luminancia relativa (WCAG) del fondo.
export function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (1.05) / (L + 0.05) >= (L + 0.05) / 0.0687 ? '#FFFFFF' : '#2D2D30';
}

const MOTIFS = {
  circle: a => `<circle cx="78" cy="22" r="34" fill="${a}" opacity=".9"/><circle cx="78" cy="22" r="20" fill="none" stroke="#fff" stroke-width="2" opacity=".55"/>`,
  stripes: a => Array.from({ length: 7 }, (_, i) => `<rect x="${-20 + i * 22}" y="-20" width="9" height="160" fill="${a}" opacity=".85" transform="rotate(28 50 50)"/>`).join(''),
  grid: a => Array.from({ length: 25 }, (_, i) => `<rect x="${54 + (i % 5) * 9}" y="${4 + Math.floor(i / 5) * 9}" width="6" height="6" rx="1.5" fill="${a}" opacity="${(0.25 + ((i * 7) % 10) / 13).toFixed(2)}"/>`).join(''),
  star: a => `<path d="M76 2 L83 20 L102 21 L87 33 L92 52 L76 41 L60 52 L65 33 L50 21 L69 20 Z" fill="${a}"/>`,
  wave: a => [0, 1, 2, 3].map(i => `<path d="M-5 ${18 + i * 11} Q 20 ${8 + i * 11} 45 ${18 + i * 11} T 105 ${18 + i * 11}" fill="none" stroke="${a}" stroke-width="5" stroke-linecap="round" opacity="${1 - i * 0.2}"/>`).join(''),
  triangle: a => `<path d="M70 4 L100 56 L40 56 Z" fill="${a}"/><path d="M70 22 L86 50 L54 50 Z" fill="#fff" opacity=".35"/>`,
  dots: a => Array.from({ length: 16 }, (_, i) => `<circle cx="${56 + (i % 4) * 12}" cy="${8 + Math.floor(i / 4) * 12}" r="${3 + (i % 3)}" fill="${a}"/>`).join(''),
};

export function coverHTML(game, size = 'sm') {
  const photo = COVERS[game.id];
  if (photo) {
    return `<div class="cover cover--${size} cover--photo" style="--c:${game.color}" aria-hidden="true">
  <img class="cover__img" src="${photo.file}" alt="" loading="lazy" decoding="async" draggable="false">
  <span class="cover__glare"></span>
  ${game.platform === 'Switch 2' ? `<span class="cover__badge" style="--t:#fff;--c:#D62839">2</span>` : ''}
</div>`;
  }
  const { kicker, main } = coverTitle(game.title);
  const motif = (MOTIFS[game.motif] || MOTIFS.circle)(game.accent);
  return `<div class="cover cover--${size}" style="--c:${game.color};--a:${game.accent};--t:${textOn(game.color)}" aria-hidden="true">
  <svg class="cover__art" viewBox="0 0 100 100" preserveAspectRatio="xMaxYMin slice">${motif}</svg>
  ${game.platform === 'Switch 2' ? '<span class="cover__badge">2</span>' : ''}
  <span class="cover__text">${kicker ? `<span class="cover__kicker">${esc(kicker)}</span>` : ''}<span class="cover__main">${esc(main)}</span></span>
  <span class="cover__glare"></span>
</div>`;
}

/**
 * La portada dentro de su caja de juego: carcasa de plástico con bisagra a la
 * izquierda, banda superior con la consola y la portada debajo. Diseño propio,
 * sin logotipos de marcas.
 */
export function caseHTML(game, size = 'sm') {
  return `<div class="gcase gcase--${size}" aria-hidden="true">
  <div class="gcase__insert">
    <span class="gcase__band"><span class="gcase__mark"><i></i><i></i></span><span class="gcase__plat">${esc(game.platform)}</span></span>
    <div class="gcase__art">${coverHTML(game, size)}</div>
  </div>
</div>`;
}

/**
 * Caja que se abre: la tapa (con la portada) gira sobre la bisagra y deja ver
 * el interior con la tarjeta del juego. Tarjeta gris para Switch y roja para Switch 2.
 */
export function boxHTML(game) {
  const kind = game.platform === 'Switch 2' ? 's2' : 's1';
  return `<div class="box">
  <div class="box__inside" aria-hidden="true">
    <span class="box__tray"></span>
    <span class="box__slot"><span class="gcard gcard--${kind}"><span class="gcard__label">${coverHTML(game, 'xs')}</span></span></span>
    <span class="box__ridges"><i></i><i></i><i></i></span>
  </div>
  <div class="box__lid">
    <div class="box__front">${caseHTML(game, 'md')}</div>
    <div class="box__back" aria-hidden="true"><span class="box__paper"><i></i><i></i><i></i><i></i><i></i></span><span class="box__clip box__clip--t"></span><span class="box__clip box__clip--b"></span></div>
  </div>
</div>`;
}
