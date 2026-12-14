// Correo a moderación cuando hay denuncias nuevas: solo cuántas son y dónde verlas, nunca su contenido.
export const SITE = 'https://click-psi-eight.vercel.app';

/** Cuerpo para la API de Brevo (POST /v3/smtp/email). */
export function reportMail(due, from) {
  const what = due.new === 1 ? '1 denuncia nueva' : `${due.new} denuncias nuevas`;
  return {
    sender: { email: from, name: 'CLICK!' },
    to: due.to.map(email => ({ email })),
    subject: `CLICK!: ${what}`,
    textContent: `Hay ${what} (${due.pending} ${due.pending === 1 ? 'pendiente' : 'pendientes'} en total).\n\n`
      + `Por seguridad, este correo no incluye lo denunciado. Revísalo en ${SITE}/moderacion.html `
      + '(te pedirá tu verificación en dos pasos).\n',
  };
}

/**
 * due(): datos del aviso, o null si no toca. undo(since): devuelve el turno si el correo no sale.
 * send(mail): lo manda. Devuelve 'nada', 'sin_moderacion' o 'enviado'.
 */
export async function notify({ due, undo, send, from }) {
  const d = await due();
  if (!d) return 'nada';
  if (!d.to.length) return 'sin_moderacion';
  try {
    await send(reportMail(d, from));
  } catch (e) {
    // Si tampoco se puede devolver el turno, lo que importa es por qué no salió el correo
    await undo(d.since).catch(() => {});
    throw e;
  }
  return 'enviado';
}
