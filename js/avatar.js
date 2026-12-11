// Avatar y fondos del perfil: dibujos propios en SVG, de estilo pegatina (contorno grueso
// y colores planos). Cada pieza tiene un id; la base de datos tiene las mismas
// (supabase/migrations/0007, tabla shop_items) y comprueba que las de pago estén compradas.

const INK = '#22223A';
const S = `stroke="${INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;

export const SLOTS = ['bg', 'face', 'skin', 'hair', 'hairColor', 'eyes', 'mouth', 'extra'];
export const SLOT_NAMES = { face: 'Cara', skin: 'Piel', eyes: 'Ojos', mouth: 'Boca', hair: 'Pelo', hairColor: 'Color de pelo', extra: 'Complemento', bg: 'Fondo' };

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pts = (cx, cy, R, r, n = 5, rot = -90) => Array.from({ length: n * 2 }, (_, i) => {
  const a = ((rot + (i * 180) / n) * Math.PI) / 180, d = i % 2 ? r : R;
  return `${(cx + d * Math.cos(a)).toFixed(1)},${(cy + d * Math.sin(a)).toFixed(1)}`;
}).join(' ');
const spiral = (cx, cy) => `M${cx} ${cy}` + Array.from({ length: 20 }, (_, i) => {
  const t = (i + 1) * 0.6, r = 0.6 * t;
  return `L${(cx + r * Math.cos(t)).toFixed(1)} ${(cy + r * Math.sin(t)).toFixed(1)}`;
}).join('');
const heart = (x, y, s = 1) => `<path d="M${x} ${y + 4 * s}c-6-4-7-9-4-11 2-1.5 4-.5 4 1.5 0-2 2-3 4-1.5 3 2 2 7-4 11z" fill="#FF4554" ${S} stroke-width="2"/>`;

// ---------- Piezas ----------
// face: d = contorno de la cara · skin/hairColor/bg: color · hair: { back, front } según el color
// eyes/mouth/extra: dibujo · extra.top: va encima del pelo
const FACES = {
  'f-redonda': ['Redonda', 0, '<circle cx="50" cy="56" r="30"/>'],
  'f-ovalada': ['Ovalada', 0, '<ellipse cx="50" cy="56" rx="26" ry="32"/>'],
  'f-cuadrada': ['Cuadrada', 0, '<rect x="21" y="27" width="58" height="58" rx="18"/>'],
  'f-gota': ['Gota', 0, '<path d="M50 24C68 24 80 44 80 62 80 78 67 88 50 88S20 78 20 62C20 44 32 24 50 24Z"/>'],
  'f-nube': ['Nube', 0, '<path d="M32 38a13 13 0 0 1 19-11 13 13 0 0 1 21 6 13 13 0 0 1 7 22 13 13 0 0 1-9 22 13 13 0 0 1-19 5 13 13 0 0 1-21-7 13 13 0 0 1-6-22 13 13 0 0 1 8-15z"/>'],
  'f-estrella': ['Estrella', 120, `<polygon points="${pts(50, 58, 40, 26)}"/>`],
  'f-gato': ['Gato', 150, '<path d="M22 44 24 18 40 30Q50 27 60 30L76 18 78 44Q82 56 78 68 70 86 50 86T22 68Q18 56 22 44Z"/>'],
};
const SKINS = {
  's-crema': ['Crema', '#FFE3C8'], 's-melocoton': ['Melocotón', '#F7C9A3'], 's-arena': ['Arena', '#E9B489'],
  's-miel': ['Miel', '#D49A68'], 's-canela': ['Canela', '#B97A4E'], 's-cacao': ['Cacao', '#8E5B3B'],
  's-cafe': ['Café', '#6B4029'], 's-ebano': ['Ébano', '#4A2C1D'], 's-menta': ['Menta', '#BDEFD8'], 's-lila': ['Lila', '#DCCBFF'],
};
const EYES = {
  'e-puntos': ['Puntos', 0, `<circle cx="39" cy="55" r="4" fill="${INK}"/><circle cx="61" cy="55" r="4" fill="${INK}"/>`],
  'e-ovalos': ['Óvalos', 0, `<ellipse cx="39" cy="55" rx="3.8" ry="6" fill="${INK}"/><ellipse cx="61" cy="55" rx="3.8" ry="6" fill="${INK}"/><circle cx="40.2" cy="52.5" r="1.4" fill="#fff"/><circle cx="62.2" cy="52.5" r="1.4" fill="#fff"/>`],
  'e-felices': ['Felices', 0, `<path d="M33 57q6-8 12 0M55 57q6-8 12 0" fill="none" ${S}/>`],
  'e-guino': ['Guiño', 0, `<ellipse cx="39" cy="55" rx="3.8" ry="6" fill="${INK}"/><path d="M55 56q6-6 12 0" fill="none" ${S}/>`],
  'e-grandes': ['Grandes', 0, `<circle cx="38" cy="54" r="8" fill="#fff" ${S} stroke-width="2.5"/><circle cx="62" cy="54" r="8" fill="#fff" ${S} stroke-width="2.5"/><circle cx="39.5" cy="55" r="4" fill="${INK}"/><circle cx="60.5" cy="55" r="4" fill="${INK}"/><circle cx="41" cy="53" r="1.4" fill="#fff"/><circle cx="62" cy="53" r="1.4" fill="#fff"/>`],
  'e-dormidos': ['Dormidos', 0, `<path d="M33 54q6 6 12 0M55 54q6 6 12 0" fill="none" ${S}/>`],
  'e-estrellas': ['Estrellas', 60, `<polygon points="${pts(39, 55, 7, 3.2)}" fill="#FFC42E" ${S} stroke-width="2"/><polygon points="${pts(61, 55, 7, 3.2)}" fill="#FFC42E" ${S} stroke-width="2"/>`],
  'e-corazones': ['Corazones', 60, heart(39, 49) + heart(61, 49)],
  'e-espiral': ['Espiral', 80, `<path d="${spiral(39, 55)}${spiral(61, 55)}" fill="none" ${S} stroke-width="1.8"/>`],
};
const MOUTHS = {
  'm-sonrisa': ['Sonrisa', 0, `<path d="M42 68q8 8 16 0" fill="none" ${S}/>`],
  'm-abierta': ['Abierta', 0, `<path d="M41 67h18q0 11-9 11t-9-11z" fill="#7A1F2B" ${S}/>`],
  'm-lengua': ['Lengua', 0, `<path d="M41 67h18q0 11-9 11t-9-11z" fill="#7A1F2B" ${S}/><path d="M45 74q5-4 10 0q-1 4-5 4t-5-4z" fill="#FF8FA3"/>`],
  'm-o': ['Sorpresa', 0, `<ellipse cx="50" cy="71" rx="4.5" ry="5.5" fill="#7A1F2B" ${S}/>`],
  'm-recta': ['Seria', 0, `<path d="M43 71h14" ${S}/>`],
  'm-mueca': ['Mueca', 0, `<path d="M42 71q9 3 16-4" fill="none" ${S}/>`],
  'm-colmillo': ['Colmillo', 40, `<path d="M42 68q8 8 16 0" fill="none" ${S}/><path d="M53 71.5l1.6 4.5 2.2-5.6" fill="#fff" ${S} stroke-width="1.8"/>`],
  'm-gato': ['Gatuna', 50, `<path d="M41 68q4.5 6 9 0q4.5 6 9 0" fill="none" ${S}/>`],
  'm-dientes': ['Dientes', 70, `<path d="M39 67h22q0 10-11 10t-11-10z" fill="#fff" ${S}/><path d="M39.5 70.5h21M46 67v9M54 67v9" stroke="${INK}" stroke-width="1.6"/>`],
};
const cap = 'M22 50C20 28 34 18 50 18S80 28 78 50C72 38 62 34 50 34S28 38 22 50Z';
const HAIRS = {
  'h-nada': ['Sin pelo', 0, () => ({})],
  'h-corto': ['Corto', 0, () => ({ front: `<path d="${cap}"/>` })],
  'h-pincho': ['De punta', 0, () => ({ front: '<path d="M22 48 24 30 32 34 34 18 44 28 50 13 56 28 66 18 68 34 76 30 78 48C70 38 60 34 50 34S30 38 22 48Z"/>' })],
  'h-flequillo': ['Flequillo', 0, () => ({ front: '<path d="M20 56C16 30 32 16 50 16S84 30 80 56H76C76 46 72 40 66 38 60 44 48 44 40 38 32 42 26 46 25 56Z"/>' })],
  'h-melena': ['Melena', 0, () => ({ back: '<path d="M18 50C16 26 32 14 50 14S84 26 82 50L84 86Q50 94 16 86Z"/>', front: '<path d="M20 50C20 28 34 18 52 18 68 18 80 30 80 48 70 34 52 30 40 34 32 37 24 42 20 50Z"/>' })],
  'h-mono': ['Moño', 0, () => ({ back: '<circle cx="50" cy="15" r="10"/>', front: `<path d="${cap}"/>` })],
  'h-cresta': ['Cresta', 90, () => ({ front: '<path d="M43 33C40 21 44 9 50 4 56 9 60 21 57 33Q50 30 43 33Z"/>' })],
  'h-coletas': ['Coletas', 100, () => ({ back: '<circle cx="16" cy="52" r="11"/><circle cx="84" cy="52" r="11"/>', front: `<path d="${cap}"/><circle cx="25" cy="48" r="3" fill="#FF4554"/><circle cx="75" cy="48" r="3" fill="#FF4554"/>` })],
  'h-afro': ['Afro', 110, () => ({ back: '<circle cx="50" cy="46" r="38"/>', front: '<path d="M22 50C22 32 34 20 50 20S78 32 78 50C74 40 68 36 62 38 58 32 54 34 50 36 46 34 42 32 38 38 32 36 26 40 22 50Z"/>' })],
  'h-tupe': ['Tupé', 120, () => ({ front: '<path d="M24 46C22 30 30 22 40 20 46 8 70 6 76 18 70 16 62 18 60 22 70 26 78 34 76 46 68 38 58 34 48 34S30 38 24 46Z"/>' })],
};
const HAIR_COLORS = {
  'c-negro': ['Negro', 0, '#2B2B38'], 'c-castano': ['Castaño', 0, '#6E4426'], 'c-rubio': ['Rubio', 0, '#F2CC5B'],
  'c-pelirrojo': ['Pelirrojo', 0, '#D9622B'], 'c-gris': ['Gris', 0, '#B9BCC6'], 'c-azul': ['Azul', 0, '#3D7BFF'],
  'c-rosa': ['Rosa', 40, '#FF8FC7'], 'c-verde': ['Verde', 40, '#3DD68C'], 'c-morado': ['Morado', 40, '#9C6CFF'], 'c-dorado': ['Dorado', 150, '#FFC42E'],
};
const EXTRAS = {
  'x-nada': ['Nada', 0, ''],
  'x-pecas': ['Pecas', 0, '<g fill="#A65F42" opacity=".75"><circle cx="31" cy="63" r="1.3"/><circle cx="35" cy="66" r="1.3"/><circle cx="29" cy="67" r="1.3"/><circle cx="69" cy="63" r="1.3"/><circle cx="65" cy="66" r="1.3"/><circle cx="71" cy="67" r="1.3"/></g>'],
  'x-coloretes': ['Coloretes', 0, '<g fill="#FF6F91" opacity=".5"><ellipse cx="32" cy="65" rx="5.5" ry="3.5"/><ellipse cx="68" cy="65" rx="5.5" ry="3.5"/></g>'],
  'x-tirita': ['Tirita', 0, `<g transform="rotate(24 31 66)"><rect x="23" y="62.5" width="16" height="7" rx="3.5" fill="#F2C38B" ${S} stroke-width="1.8"/><rect x="28.5" y="63.6" width="5" height="4.8" rx="1" fill="#E3A465"/></g>`],
  'x-lunar': ['Lunar', 0, `<circle cx="63" cy="75" r="1.7" fill="${INK}"/>`],
  'x-gafas': ['Gafas', 50, `<g fill="#fff" fill-opacity=".28" ${S}><circle cx="39" cy="55" r="9"/><circle cx="61" cy="55" r="9"/></g><path d="M48 54q2-2 4 0M30 53l-8-3M70 53l8-3" fill="none" ${S} stroke-width="2.5"/>`],
  'x-gorra': ['Gorra', 80, `<path d="M21 42C21 24 34 14 50 14S79 24 79 42Z" fill="#00A6A6" ${S}/><path d="M50 40H90Q90 47 82 47H50Z" fill="#00A6A6" ${S}/><path d="M24 33Q50 26 76 33" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>`, true],
  'x-orejas': ['Orejas de oso', 100, `<circle cx="26" cy="26" r="10" fill="#8B5A3C" ${S}/><circle cx="74" cy="26" r="10" fill="#8B5A3C" ${S}/><circle cx="26" cy="26" r="4.5" fill="#F3A7B5"/><circle cx="74" cy="26" r="4.5" fill="#F3A7B5"/>`, true],
  'x-auriculares': ['Auriculares', 120, `<path d="M19 56C17 30 32 16 50 16S83 30 81 56" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/><path d="M19 56C17 30 32 16 50 16S83 30 81 56" fill="none" stroke="#FF4554" stroke-width="2.5" stroke-linecap="round"/><rect x="11" y="48" width="12" height="18" rx="5" fill="#FF4554" ${S}/><rect x="77" y="48" width="12" height="18" rx="5" fill="#FF4554" ${S}/>`, true],
  'x-antena': ['Antena', 140, `<path d="M50 24V9" ${S}/><circle cx="50" cy="8" r="5" fill="#FFC42E" ${S}/>`, true],
  'x-corona': ['Corona', 300, `<path d="M32 27 33 10 42 18 50 6 58 18 67 10 68 27Z" fill="#FFC42E" ${S}/><circle cx="50" cy="20" r="2.6" fill="#FF4554"/><circle cx="40" cy="23" r="2" fill="#00C3E3"/><circle cx="60" cy="23" r="2" fill="#00C3E3"/>`, true],
};
const stripes = (a, b) => `<rect width="100" height="100" fill="${a}"/><path d="${Array.from({ length: 9 }, (_, i) => `M${i * 24 - 100} 100 L${i * 24} 0`).join(' ')}" stroke="${b}" stroke-width="9"/>`;
const BGS = {
  'g-cian': ['Cian', 0, '#00C3E3'], 'g-rojo': ['Rojo', 0, '#FF6B76'], 'g-amarillo': ['Amarillo', 0, '#FFD45C'],
  'g-verde': ['Verde', 0, '#5FDDA0'], 'g-morado': ['Morado', 0, '#A58BFF'], 'g-gris': ['Gris', 0, '#CDD1DA'],
  'g-rayas': ['Rayas', 60, stripes('#7FE6F5', '#4FD3EA')],
  'g-lunares': ['Lunares', 60, `<rect width="100" height="100" fill="#FFB3C1"/><g fill="#fff" opacity=".7">${[...Array(25)].map((_, i) => `<circle cx="${(i % 5) * 22 + (Math.floor(i / 5) % 2) * 11 + 6}" cy="${Math.floor(i / 5) * 22 + 6}" r="4.5"/>`).join('')}</g>`],
  'g-cuadros': ['Cuadros', 80, `<rect width="100" height="100" fill="#FFE08A"/><g fill="#FFC42E">${[...Array(25)].map((_, i) => ((i % 5) + Math.floor(i / 5)) % 2 ? '' : `<rect x="${(i % 5) * 20}" y="${Math.floor(i / 5) * 20}" width="20" height="20"/>`).join('')}</g>`],
  'g-estrellas': ['Estrellas', 90, `<rect width="100" height="100" fill="#3B2F7A"/><g fill="#FFE08A">${[[14, 16, 5], [82, 14, 4], [88, 60, 5], [10, 74, 4], [30, 92, 3], [72, 90, 3], [50, 8, 3]].map(([x, y, r]) => `<polygon points="${pts(x, y, r, r * 0.45)}"/>`).join('')}</g>`],
};

// ---------- Banners (300 × 100) ----------
// Cada gradiente lleva el id de su banner: dos dibujos iguales en la página comparten id sin problema.
const grad = (id, stops, vertical = true) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient></defs>`;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const cloud = (x, y, s) => `<g fill="#fff" transform="translate(${x} ${y}) scale(${s})"><circle cx="0" cy="0" r="12"/><circle cx="14" cy="-6" r="15"/><circle cx="30" cy="0" r="11"/><rect x="0" y="0" width="30" height="11"/></g>`;
const BANNERS = {
  'b-cielo': ['Cielo', 0, `${grad('bn-cielo', [[0, '#7FD8FF'], [1, '#E6F8FF']])}<rect width="300" height="100" fill="url(#bn-cielo)"/>${cloud(40, 40, 1)}${cloud(190, 26, 0.8)}${cloud(250, 70, 1.1)}`],
  'b-atardecer': ['Atardecer', 0, `${grad('bn-atardecer', [[0, '#FF8A5B'], [0.6, '#FFC07A'], [1, '#FFE3A3']])}<rect width="300" height="100" fill="url(#bn-atardecer)"/><circle cx="220" cy="70" r="28" fill="#FFF1B8"/><path d="M0 80Q60 62 130 78T300 72V100H0Z" fill="#E96A6A"/><path d="M0 92Q90 78 170 90T300 86V100H0Z" fill="#C94F6D"/>`],
  'b-menta': ['Menta', 0, `<rect width="300" height="100" fill="#BDEFD8"/><g fill="#fff" opacity=".45"><circle cx="40" cy="20" r="34"/><circle cx="160" cy="90" r="44"/><circle cx="270" cy="24" r="28"/></g>`],
  'b-noche': ['Noche', 0, `${grad('bn-noche', [[0, '#17163B'], [1, '#3A3478']])}<rect width="300" height="100" fill="url(#bn-noche)"/><circle cx="250" cy="30" r="14" fill="#FFF3C4"/><circle cx="256" cy="26" r="12" fill="#211F4D"/><g fill="#fff">${[[30, 20], [70, 60], [110, 30], [150, 75], [190, 18], [130, 50], [60, 85], [215, 70], [280, 80]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.6"/>`).join('')}</g>`],
  'b-cuadricula': ['Cuadrícula', 40, `<rect width="300" height="100" fill="#F4F7FF"/><path d="${[...Array(31)].map((_, i) => `M${i * 10} 0V100`).join('')}${[...Array(11)].map((_, i) => `M0 ${i * 10}H300`).join('')}" stroke="#C8D6FF" stroke-width="1"/><path d="${[...Array(7)].map((_, i) => `M${i * 50} 0V100`).join('')}M0 50H300" stroke="#9DB4FF" stroke-width="1.5"/>`],
  'b-ondas': ['Ondas', 60, `<rect width="300" height="100" fill="#00C3E3"/>${['#4FD8EE', '#8BE7F6', '#C9F4FB'].map((c, i) => `<path d="M0 ${40 + i * 18}Q37 ${28 + i * 18} 75 ${40 + i * 18}T150 ${40 + i * 18}T225 ${40 + i * 18}T300 ${40 + i * 18}V100H0Z" fill="${c}"/>`).join('')}`],
  'b-confeti': ['Confeti', 90, (() => { seed = 11; const cs = ['#FF4554', '#FFC42E', '#00C3E3', '#3DD68C', '#9C6CFF']; return `<rect width="300" height="100" fill="#FFF8EC"/>${[...Array(46)].map((_, i) => { const x = (rnd() * 300).toFixed(0), y = (rnd() * 100).toFixed(0), r = (rnd() * 180).toFixed(0); return i % 3 ? `<rect x="${x}" y="${y}" width="7" height="3.5" rx="1.5" fill="${cs[i % 5]}" transform="rotate(${r} ${x} ${y})"/>` : `<circle cx="${x}" cy="${y}" r="2.6" fill="${cs[i % 5]}"/>`; }).join('')}`; })()],
  'b-estrellas': ['Estrellas', 120, `${grad('bn-estrellas', [[0, '#5B3FD1'], [1, '#B05BE0']], false)}<rect width="300" height="100" fill="url(#bn-estrellas)"/><g fill="#FFE08A">${[[30, 30, 9], [92, 70, 6], [150, 24, 7], [210, 64, 10], [268, 28, 6], [60, 82, 4], [180, 88, 4]].map(([x, y, r]) => `<polygon points="${pts(x, y, r, r * 0.45)}"/>`).join('')}</g>`],
  'b-montanas': ['Montañas', 150, `${grad('bn-montanas', [[0, '#9EE6FF'], [1, '#F0FBFF']])}<rect width="300" height="100" fill="url(#bn-montanas)"/><path d="M0 100 60 40 110 100Z" fill="#7C8CC7"/><path d="M80 100 160 26 240 100Z" fill="#5E6FB3"/><path d="M160 26 174 39 167 36 160 41 153 36 146 39Z" fill="#fff"/><path d="M200 100 260 50 320 100Z" fill="#7C8CC7"/><path d="M0 100Q80 80 150 92T300 88V100Z" fill="#4CC38A"/>`],
  'b-arcoiris': ['Arcoíris', 200, `<rect width="300" height="100" fill="#EAF7FF"/><g fill="none" stroke-width="9">${['#FF4554', '#FF9A3D', '#FFC42E', '#3DD68C', '#00A3E0', '#7A5CFF'].map((c, i) => `<path d="M${60 + i * 9} 110A${90 - i * 9} ${90 - i * 9} 0 0 1 ${240 - i * 9} 110" stroke="${c}"/>`).join('')}</g>${cloud(36, 86, 1)}${cloud(232, 86, 1)}`],
  'b-pixel': ['Píxeles', 250, (() => { seed = 5; let out = '<rect width="300" height="100" fill="#FF9EB5"/><rect y="0" width="300" height="30" fill="#FFB8C8"/><rect x="230" y="20" width="20" height="20" fill="#FFE08A"/>'; for (let x = 0; x < 30; x++) { const h = 3 + Math.floor(rnd() * 5); for (let y = 10 - h; y < 10; y++) out += `<rect x="${x * 10}" y="${y * 10}" width="10" height="10" fill="${y > 10 - h && rnd() < 0.22 ? '#FFE08A' : x % 3 ? '#3A3478' : '#4B4391'}"/>`; } return out; })()],
};

// ---------- Catálogo ----------
const add = (list, kind, slot, table) => Object.entries(table).forEach(([id, v]) => list.push({ id, kind, slot, name: v[0], price: typeof v[1] === 'number' ? v[1] : 0 }));
export const PIECES = [];
add(PIECES, 'avatar', 'face', FACES);
Object.entries(SKINS).forEach(([id, [name]]) => PIECES.push({ id, kind: 'avatar', slot: 'skin', name, price: 0 }));
add(PIECES, 'avatar', 'eyes', EYES);
add(PIECES, 'avatar', 'mouth', MOUTHS);
add(PIECES, 'avatar', 'hair', HAIRS);
add(PIECES, 'avatar', 'hairColor', HAIR_COLORS);
add(PIECES, 'avatar', 'extra', EXTRAS);
add(PIECES, 'avatar', 'bg', BGS);
add(PIECES, 'banner', null, BANNERS);

const BY_ID = new Map(PIECES.map(p => [p.id, p]));
export const piece = id => BY_ID.get(id);
export const isFree = id => BY_ID.get(id)?.price === 0;

export const DEFAULT_AVATAR = {
  bg: 'g-cian', face: 'f-redonda', skin: 's-melocoton', hair: 'h-corto', hairColor: 'c-castano', eyes: 'e-ovalos', mouth: 'm-sonrisa', extra: 'x-nada',
};
export const DEFAULT_BANNER = 'b-cielo';

export function normalizeAvatar(obj) {
  const out = { ...DEFAULT_AVATAR };
  if (!obj || typeof obj !== 'object') return out;
  for (const slot of SLOTS) if (BY_ID.get(obj[slot])?.slot === slot) out[slot] = obj[slot];
  return out;
}

const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

export function avatarSvg(obj, { size = 64, title = '' } = {}) {
  const a = normalizeAvatar(obj);
  const skin = SKINS[a.skin][1];
  const hc = HAIR_COLORS[a.hairColor][2];
  const hair = HAIRS[a.hair][2]();
  const bg = BGS[a.bg][2];
  const extra = EXTRAS[a.extra];
  const clip = `av${hash(JSON.stringify(a))}`;
  const group = (d, fill) => (d ? `<g fill="${fill}" ${S}>${d}</g>` : '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img"${title ? '' : ' aria-hidden="true"'}>`
    + (title ? `<title>${esc(title)}</title>` : '')
    + `<defs><clipPath id="${clip}"><rect width="100" height="100" rx="24"/></clipPath></defs>`
    + `<g clip-path="url(#${clip})">${bg.startsWith('#') ? `<rect width="100" height="100" fill="${bg}"/>` : bg}`
    + group(hair.back, hc)
    + group(FACES[a.face][2], skin)
    + (extra[3] ? '' : extra[2])
    + EYES[a.eyes][2] + MOUTHS[a.mouth][2]
    + group(hair.front, hc)
    + (extra[3] ? extra[2] : '')
    + '</g></svg>';
}

export function bannerSvg(id) {
  const b = BANNERS[id] ?? BANNERS[DEFAULT_BANNER];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${b[2]}</svg>`;
}
