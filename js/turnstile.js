// Antibots de Cloudflare Turnstile para pedir el correo de acceso.
// Sin clave del sitio no se carga nada y token() devuelve undefined.
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const WAIT = 120_000; // si hay que pulsar la casilla, da tiempo de sobra

function loadScript() {
  return new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('captcha-load')));
    s.onerror = () => { s.remove(); reject(new Error('captcha-load')); };
    document.head.append(s);
  });
}

/**
 * token(): un token nuevo cada vez (espera a que Turnstile lo dé). Falla con
 * Error('captcha-load') si el script no carga, con Error('captcha-domain') si Cloudflare no
 * admite esta dirección (códigos 1102xx) y con Error('captcha') si la comprobación falla.
 * reset(): pide otro token (los tokens solo valen una vez).
 */
export function createCaptcha({ siteKey, el, load = loadScript }) {
  if (!siteKey) return { warm() {}, token: async () => undefined, reset() {} };
  let ts = null, id = null, current = null, ready = null;
  let failed = null; // un fallo que llegó antes de pedir el token (p. ej. al abrir la ventana)
  let waiters = [];
  const settle = (fn, arg) => { const w = waiters; waiters = []; w.forEach(x => x[fn](arg)); };

  function init() {
    ready ??= load().then(api => {
      ts = api;
      id = ts.render(el, {
        sitekey: siteKey, language: 'es', appearance: 'interaction-only',
        callback: t => { failed = null; if (waiters.length) settle('resolve', t); else current = t; },
        'error-callback': code => {
          current = null;
          const err = new Error(/^1102/.test(String(code)) ? 'captcha-domain' : 'captcha');
          if (waiters.length) settle('reject', err); else failed = err;
        },
        'expired-callback': () => { current = null; ts.reset(id); },
      });
    }).catch(err => { ready = null; throw err; });
    return ready;
  }

  return {
    warm() { init().catch(() => {}); },
    async token() {
      await init();
      if (current) { const t = current; current = null; return t; }
      // Si ya había fallado, se dice al momento y se prepara otro intento para el siguiente envío
      if (failed) { const err = failed; failed = null; ts.reset(id); throw err; }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waiters = waiters.filter(w => w.resolve !== done); reject(new Error('captcha')); }, WAIT);
        const done = t => { clearTimeout(timer); resolve(t); };
        waiters.push({ resolve: done, reject: e => { clearTimeout(timer); reject(e); } });
      });
    },
    reset() { if (ts && id != null) { current = null; failed = null; ts.reset(id); } },
  };
}
