// Función de Supabase: avisa por correo a las cuentas que llevan 2 años sin entrar de que se borrarán en 30 días.
// La llama pg_cron una vez al día, cuando inactive_mail_wanted() dice que hay a quién avisar.
// Secretos: BREVO_API_KEY (clave de API de Brevo, la pone el dueño en Supabase) y MAIL_FROM (remitente verificado en Brevo).
// NOTIFY_SECRET: contraseña que solo conocen esta función y pg_cron (en Vault como notify_secret).
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase.
import { warnInactive } from './inactive.js';

const need = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`Falta el secreto ${k}`);
  return v;
};

Deno.serve(async req => {
  try {
    if (req.headers.get('x-notify-secret') !== need('NOTIFY_SECRET')) return new Response('No autorizado', { status: 401 });
    const url = need('SUPABASE_URL');
    const key = need('SUPABASE_SERVICE_ROLE_KEY');
    const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
      const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
        method: 'POST', body: JSON.stringify(args),
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      });
      if (!res.ok) throw new Error(`Base de datos, ${fn}: ${res.status} ${(await res.text()).slice(0, 300)}`);
      const text = await res.text(); // las funciones sin resultado (void) responden vacío
      return text ? JSON.parse(text) : null;
    };
    const result = await warnInactive({
      due: () => rpc('inactive_mail_due'),
      undo: (ids: string[]) => rpc('inactive_mail_undo', { p_ids: ids }),
      from: need('MAIL_FROM'),
      send: async (mail: unknown) => {
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST', body: JSON.stringify(mail),
          headers: { 'api-key': need('BREVO_API_KEY'), 'Content-Type': 'application/json', Accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`Brevo respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
      },
    });
    return Response.json({ result });
  } catch (e) {
    console.error(String(e));
    return Response.json({ error: String(e) }, { status: 500 });
  }
});
