// Chat entre amigos, denuncias y avisos. Todo pasa por funciones del servidor
// (supabase/migrations/0009 y 0010); aquí solo se avisa antes de mandar con las mismas reglas.
import { explainFriend } from './friends.js';

export function chatApi(client) {
  const call = async (fn, args) => {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw error;
    return data;
  };
  return {
    send: (user, body) => call('send_message', { p_to: user, p_body: body }),
    remove: id => call('delete_message', { p_id: id }),
    read: user => call('mark_read', { p_user: user }),
    page: (user, before = null) => call('conversation', { p_user: user, p_before: before }),
    acceptRules: () => call('accept_rules'),
    reportMessage: (id, reason, note) => call('report_message', { p_message: id, p_reason: reason, p_note: note || null }),
    reportName: (user, reason, note) => call('report_name', { p_user: user, p_reason: reason, p_note: note || null }),
    seen: id => call('seen_notice', { p_id: id }),
  };
}

/** Espacios y saltos de línea seguidos en uno, y sin espacios a los lados. */
export const cleanText = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// Las mismas reglas que public.chat_problem; tests/chat-cases.json se prueba en los dos sitios.
const WORD = 'a-z0-9\\u00C0-\\u024F_-';
const TLD = 'com|es|net|org|gg|io|me|tv|ly|co|xyz|app|link|info|eu|uk|de|fr|it|ru|be|ch|us|cat|gal|eus';
const LINK = new RegExp(`https?://|www\\.|(^|[^${WORD}])[a-z0-9-]+\\.(${TLD})($|[^${WORD}])`);
const MAIL = /[^\s@]+\s*@\s*[^\s@]+\s*\.\s*[a-z]{2,}/;

// Redes y apps de fuera (sin letras repetidas, como quedan tras normalizar). «snap» solo no: hay un juego que se llama así.
const APPS = ['instagram', 'insta', 'ig', 'tiktok', 'discord', 'whatsap', 'wasap', 'guasap', 'wsp', 'wpp', 'telegram',
  'snapchat', 'kik', 'skype', 'facebok', 'fb', 'mesenger', 'twiter'];
const ACCENTS = ['áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'];
const LEET = ['013457@$', 'oieastas'];
const DIGITS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
const translate = (s, [from, to]) => [...s].map(c => { const i = from.indexOf(c); return i < 0 ? c : to[i]; }).join('');
const collapse = s => s.replace(/(.)\1+/g, '$1');

// ¿Nombra una red o app? Palabra a palabra (no «instalar» ni «discordia»), dos palabras juntas
// («tik tok») o letras sueltas seguidas («d i s c o r d»), aunque cambie letras por números («1nsta»).
function namesApp(plain) {
  const toks = translate(plain, LEET).match(/[a-z]+/g) ?? [];
  let run = '';
  const runHasApp = () => run.length >= 3 && APPS.some(a => a.length >= 4 && collapse(run).includes(a));
  for (let i = 0; i < toks.length; i++) {
    if (APPS.includes(collapse(toks[i]))) return true;
    if (i + 1 < toks.length && APPS.includes(collapse(toks[i] + toks[i + 1]))) return true;
    if (toks[i].length === 1) run += toks[i];
    else { if (runHasApp()) return true; run = ''; }
  }
  return runHasApp();
}

/** null si se puede mandar; si no, vacio, largo, correo, enlace, telefono o redes. */
export function chatProblem(s) {
  const t = cleanText(s);
  if (!t) return 'vacio';
  if ([...t].length > 500) return 'largo';
  const l = t.toLowerCase();
  if (MAIL.test(l)) return 'correo';
  // «algo . com» y «w w w» cuentan como enlace; «ayer. Es» no
  if (LINK.test(l.replace(/\s+\.\s*/g, '.').replace(/w\s+w\s+w\./g, 'www.'))) return 'enlace';
  const plain = translate(l, ACCENTS);
  // Cifras escritas con letras («seis cinco…») cuentan como cifras
  const nums = plain.replace(new RegExp(`(^|[^a-z0-9_])(${DIGITS.join('|')})(?=$|[^a-z0-9_])`, 'g'), (_, b, w) => b + DIGITS.indexOf(w));
  // 7 cifras o más, aunque vayan separadas por espacios, puntos, guiones o paréntesis
  if (/[0-9]{7,}/.test(nums.replace(/([0-9])[\s.\-–—()+/]+(?=[0-9])/g, '$1'))) return 'telefono';
  // @usuario, usuario#1234 o el nombre de una red
  if (/(^|[^a-z0-9_])@\s*[a-z0-9_.]{3,}/.test(l) || /[a-z0-9_.]{2,}#[0-9]{4}/.test(l) || namesApp(plain)) return 'redes';
  return null;
}

export const CHAT_ERRORS = {
  vacio: 'Escribe algo antes de enviar.',
  largo: 'El mensaje es demasiado largo: como mucho 500 caracteres.',
  enlace: 'No se pueden mandar enlaces ni direcciones web.',
  correo: 'No se pueden mandar correos electrónicos.',
  telefono: 'No se pueden mandar números de teléfono (ni 7 cifras o más seguidas).',
  redes: 'No se pueden pasar redes sociales ni usuarios de otras apps (Instagram, Discord, @nombre…). Aquí se habla solo por CLICK!.',
  normas: 'Acepta las normas del chat para poder escribir.',
  suspendido: 'Tu cuenta está suspendida: ahora no puedes hacer esto.',
  en_revision: 'Tu chat está en pausa mientras moderación revisa unas denuncias. Podrás volver a escribir cuando termine.',
  muchos_mensajes: 'Has enviado muchos mensajes seguidos. Espera un minuto.',
  no_existe: 'Eso ya no está.',
  motivo: 'Elige un motivo.',
  nota: 'La nota es demasiado larga: como mucho 200 caracteres.',
  ya_denunciado: 'Ya lo habías denunciado. Lo revisaremos pronto.',
  muchas_denuncias: 'Has enviado muchas denuncias hoy. Si te molesta alguien, bloquéalo.',
  no_moderador: 'Esta página es solo para moderación.',
  accion: 'Esa decisión no vale para esta denuncia.',
};
export const explainChat = err => CHAT_ERRORS[err?.message] ?? explainFriend(err);

export const REPORT_REASONS = [
  ['acoso', 'Insultos o acoso'],
  ['sexual', 'Contenido sexual'],
  ['datos', 'Pide datos personales o quedar'],
  ['spam', 'Spam'],
  ['otro', 'Otra cosa'],
];

// Cómo se dice el motivo dentro de una frase («… por insultos o acoso»)
const REASON_TEXT = {
  acoso: 'insultos o acoso', sexual: 'contenido sexual', datos: 'pedir datos personales o quedar',
  spam: 'spam', otro: 'no cumplir las normas', nombre: 'un nombre inapropiado',
};
export const day = d => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
const APPEAL = ' Si crees que es un error, escríbenos.';

/** El texto de un aviso para quien lo recibe. */
export function noticeText(n) {
  if (n?.kind === 'report_done') return 'Revisamos tu denuncia. Gracias por avisar.';
  const why = REASON_TEXT[n?.reason] ?? REASON_TEXT.otro;
  const cant = 'no puedes chatear, pedir amistad ni cambiar tu nombre.';
  switch (n?.action) {
    case 'suspender7': return `Tu cuenta está suspendida hasta el ${day(n.until)} por ${why}. Mientras tanto ${cant}${APPEAL}`;
    case 'suspender': return `Tu cuenta está suspendida para siempre por ${why}. Ya ${cant}${APPEAL}`;
    case 'borrar': return `Hemos borrado un mensaje tuyo por ${why}.${APPEAL}`;
    case 'renombrar': return `Hemos cambiado tu nombre a «Jugador» por ${why}. Puedes elegir otro que cumpla las normas.${APPEAL}`;
    case 'levantar': return 'Hemos levantado la suspensión de tu cuenta. Ya puedes volver a chatear.';
    default: return `Aviso: algo que has escrito no cumple las normas (${why}). Si se repite, la cuenta se puede suspender.${APPEAL}`;
  }
}
