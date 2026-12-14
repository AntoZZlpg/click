// Aviso a las cuentas que llevan 2 años sin entrar: si no entran en 30 días, se borran.
export const SITE = 'https://click-psi-eight.vercel.app';
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const longDate = iso => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
};

/** Cuerpo para la API de Brevo (POST /v3/smtp/email): un correo para una persona. */
export function inactiveMail(d, from) {
  const when = longDate(d.delete_on);
  return {
    sender: { email: from, name: 'CLICK!' },
    to: [{ email: d.email }],
    subject: `CLICK!: tu cuenta se borrará el ${when}`,
    textContent: 'Hola:\n\n'
      + 'Hace más de 2 años que no entras en tu cuenta de CLICK!. Para no guardar datos que ya no usas, '
      + `el ${when} la borraremos con todo lo que tiene: tus listas, tus monedas, tu perfil, tus amigos y tus mensajes.\n\n`
      + `Si quieres conservarla, solo tienes que entrar antes de esa fecha en ${SITE} con este correo.\n`
      + 'Si no, no tienes que hacer nada.\n',
  };
}

/**
 * due(): las cuentas a las que avisar ([{ id, email, delete_on }]), ya apuntadas como avisadas.
 * undo(ids): deshace el aviso de las que no han recibido el correo. send(mail): lo manda.
 */
export async function warnInactive({ due, undo, send, from }) {
  const list = await due() ?? [];
  const failed = [];
  let firstError = null;
  for (const d of list) {
    try {
      await send(inactiveMail(d, from));
    } catch (e) {
      failed.push(d.id);
      firstError ??= e;
    }
  }
  if (failed.length) await undo(failed).catch(() => {});
  if (list.length && failed.length === list.length) throw firstError;
  return { sent: list.length - failed.length, failed: failed.length };
}
