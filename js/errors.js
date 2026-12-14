// Si algo falla en el navegador de alguien, lo apunta en Supabase (log_client_error, ver
// supabase/migrations/0017) para que moderación lo vea. Solo la página y el mensaje del error;
// el servidor además quita correos, identificadores y números largos.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const MAX = 5;
// Fallos de conexión: no son un error de la web, y sin red tampoco llegarían
const NETWORK = /^(Failed to fetch|NetworkError\b|Load failed|The network connection was lost)/i;

const file = url => {
  try { return new URL(url).pathname.split('/').pop() || '/'; } catch { return ''; }
};

export function describeError(ev, origin) {
  if (ev.type === 'unhandledrejection') {
    const r = ev.reason;
    if (r === undefined || r === null) return 'Promesa: sin motivo';
    const text = r instanceof Error ? `${r.name}: ${r.message}` : String(r?.message ?? r);
    if (NETWORK.test(r?.message ?? '')) return null;
    return `Promesa: ${text}`;
  }
  const message = String(ev.message || '').replace(/^Uncaught\s+/, '');
  if (!message || message === 'Script error.') return null;
  if (!ev.filename) return null;
  let from;
  try { from = new URL(ev.filename).origin; } catch { return null; }
  if (from !== origin) return null;
  return `${message} (${file(ev.filename)}:${ev.lineno ?? 0})`;
}

function post(page, message) {
  fetch(`${SUPABASE_URL}/rest/v1/rpc/log_client_error`, {
    method: 'POST',
    keepalive: true,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_page: page, p_message: message }),
  }).catch(() => {});
}

export function initErrorLog({ target, origin, page, send = post }) {
  const seen = new Set();
  const handle = ev => {
    try {
      if (seen.size >= MAX) return;
      const message = describeError(ev, origin);
      if (!message || seen.has(message)) return;
      seen.add(message);
      send(page(), message);
    } catch { /* apuntar un error nunca debe causar otro */ }
  };
  target.addEventListener('error', handle);
  target.addEventListener('unhandledrejection', handle);
}

if (typeof window !== 'undefined' && SUPABASE_URL) {
  initErrorLog({ target: window, origin: location.origin, page: () => location.pathname });
}
