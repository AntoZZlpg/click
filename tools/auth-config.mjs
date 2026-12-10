// Configura los correos de acceso de Supabase (plantillas en español, código de 6 cifras
// que caduca en 10 minutos, tope de envíos). Usa la API de gestión de Supabase; el token
// lo añade el proxy del entorno, así que aquí no hay ninguna clave.
//   NODE_USE_ENV_PROXY=1 node tools/auth-config.mjs
import { readFile } from 'node:fs/promises';

const API = 'https://api.supabase.com/v1/projects/vipfeptoammnbrvytrdu/config/auth';
const headers = { Authorization: 'Bearer proxy', 'Content-Type': 'application/json' };
const tpl = f => readFile(new URL(`../supabase/templates/${f}`, import.meta.url), 'utf8');

const before = await (await fetch(API, { headers })).json();
if (!before.smtp_host) {
  console.error('Falta el SMTP propio (Brevo) en Supabase: sin él no se pueden cambiar las plantillas.');
  process.exit(1);
}
const res = await fetch(API, {
  method: 'PATCH', headers,
  body: JSON.stringify({
    mailer_otp_length: 6,
    mailer_otp_exp: 600,
    rate_limit_email_sent: 30,
    mailer_subjects_magic_link: 'Tu código para entrar en CLICK!',
    mailer_templates_magic_link_content: await tpl('acceso.html'),
    mailer_subjects_confirmation: 'Bienvenido a CLICK!: tu código',
    mailer_templates_confirmation_content: await tpl('alta.html'),
  }),
});
if (!res.ok) { console.error('Supabase respondió', res.status, await res.text()); process.exit(1); }
const after = await (await fetch(API, { headers })).json();
const show = ['smtp_host', 'smtp_port', 'smtp_sender_name', 'mailer_otp_length', 'mailer_otp_exp', 'rate_limit_email_sent', 'mailer_subjects_magic_link', 'mailer_subjects_confirmation'];
console.log(Object.fromEntries(show.map(k => [k, after[k]])));
