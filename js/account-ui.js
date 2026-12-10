// Ventana «Tu cuenta»: entrar con un código por correo, cerrar sesión y borrar la cuenta.
// La biblioteca de Supabase (≈220 kB) solo se carga si abres la ventana o ya tenías sesión.
import { createSync, supabaseApi } from './account.js';
import { createCaptcha } from './turnstile.js';

const LIB = 'vendor/supabase-2.120.0.js';
const $ = id => document.getElementById(id);

let libPromise = null;
function loadLib() {
  libPromise ??= new Promise((resolve, reject) => {
    if (window.supabase?.createClient) return resolve(window.supabase);
    const s = document.createElement('script');
    s.src = LIB;
    s.onload = () => resolve(window.supabase);
    s.onerror = () => { libPromise = null; reject(new Error('No se pudo cargar la biblioteca de cuentas')); };
    document.head.append(s);
  });
  return libPromise;
}

const AUTH_ERRORS = [
  [/captcha-load/, 'No se pudo cargar la comprobación antibots. Desactiva el bloqueador de anuncios para esta web o prueba en otro navegador.'],
  [/captcha/i, 'La comprobación antibots ha fallado. Vuelve a probar.'],
  [/rate limit|too many|429|security purposes/i, 'Se han pedido demasiados correos. Espera un rato y vuelve a probar.'],
  [/expired|invalid|otp/i, 'Ese código no vale o ha caducado. Revisa el último correo o pide otro.'],
  [/signups? not allowed/i, 'Ahora mismo no se pueden crear cuentas nuevas.'],
  [/fetch|network|load/i, 'No hay conexión con el servidor de cuentas. Prueba de nuevo en un momento.'],
];
const explain = (err, fallback) => AUTH_ERRORS.find(([re]) => re.test(`${err?.message ?? ''} ${err?.code ?? ''} ${err?.status ?? ''}`))?.[1] ?? fallback;

export function initAccount({ url, key, captchaKey = '', store, sound, onSynced = () => {}, open: openDlg, close: closeDlg }) {
  const dlg = $('acctDlg');
  const btn = $('userBtn');
  const forms = { email: $('acctEmail'), code: $('acctCode'), in: $('acctIn') };
  const storageKey = url ? `sb-${new URL(url).hostname.split('.')[0]}-auth-token` : '';
  let client = null;
  let sync = null;
  let email = '';
  const captcha = createCaptcha({ siteKey: url ? captchaKey : '', el: $('acctCaptcha') });

  const msg = (panel, text = '', error = false) => {
    const el = forms[panel].querySelector('[role="status"]');
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };
  function show(panel) {
    for (const [k, el] of Object.entries(forms)) el.hidden = k !== panel;
    const first = forms[panel].querySelector('input, button');
    if (dlg.open) first?.focus();
  }
  function setBusy(form, busy) {
    form.querySelectorAll('button, input').forEach(el => { el.disabled = busy; });
    form.setAttribute('aria-busy', String(busy));
  }

  async function getClient() {
    if (client) return client;
    const lib = await loadLib();
    // PKCE: el enlace del correo vuelve con ?code=… y se canjea en este mismo navegador
    client = lib.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey } });
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') signedOut();
      else if (session?.user && !sync) signedIn(session.user);
    });
    return client;
  }

  async function signedIn(user) {
    btn.classList.add('is-in');
    btn.setAttribute('aria-label', `Tu cuenta: ${user.email}`);
    $('acctWho').textContent = user.email;
    show('in');
    sync = createSync({ store, api: supabaseApi(client, user.id) });
    try {
      await sync.start();
      onSynced();
    } catch (err) {
      console.warn('No se pudieron traer tus listas', err);
      msg('in', 'No se pudieron traer tus listas ahora. Lo que cambies se guardará cuando vuelva la conexión.', true);
    }
  }
  function signedOut() {
    sync?.stop(); sync = null;
    btn.classList.remove('is-in');
    btn.setAttribute('aria-label', 'Tu cuenta: sin entrar');
    show('email');
  }

  // Vuelta desde el enlace del correo: ?code=… (entrar) o ?error_description=… (enlace caducado)
  const params = new URLSearchParams(location.search);
  const fromLink = params.has('code');
  const linkError = params.get('error_description') || params.get('error');
  const cleanUrl = () => history.replaceState(history.state, '', location.pathname + location.hash);
  if (linkError) {
    cleanUrl();
    openDlg(dlg);
    show('email');
    msg('email', 'Ese enlace ya no vale o ha caducado. Pide otro correo.', true);
  }

  // Si ya había sesión en este navegador, se recupera sin abrir nada
  if (storageKey) {
    let had = false;
    try { had = !!localStorage.getItem(storageKey); } catch { /* sin almacenamiento */ }
    if (had || fromLink) {
      getClient().then(c => c.auth.getSession()).then(({ data }) => {
        if (!fromLink) return;
        cleanUrl();
        if (data?.session) { openDlg(dlg); show('in'); sound.play('fanfare'); }
        else { openDlg(dlg); show('email'); msg('email', 'Ese enlace ya no vale o ha caducado. Pide otro correo.', true); }
      }).catch(err => console.warn(err));
    }
  }

  btn.addEventListener('click', () => {
    openDlg(dlg);
    sound.play('open');
    if (!sync) show(forms.code.hidden ? 'email' : 'code');
    if (!sync) captcha.warm();
    if (url) getClient().catch(() => msg('email', explain({ message: 'network' }), true));
    else msg('email', 'Las cuentas no están disponibles en esta copia de la web.', true);
  });
  dlg.addEventListener('cancel', e => { e.preventDefault(); closeDlg(dlg); });
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) closeDlg(dlg); });

  forms.email.addEventListener('submit', async e => {
    e.preventDefault();
    const input = forms.email.elements.email;
    email = input.value.trim();
    const okMail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    input.setAttribute('aria-invalid', String(!okMail));
    if (!okMail) return msg('email', 'Escribe un correo completo, por ejemplo nombre@correo.es.', true);
    if (!$('acctAge').checked) return msg('email', 'Para crear una cuenta tienes que tener 14 años o más.', true);
    if (!$('acctPrivacy').checked) return msg('email', 'Marca que has leído la política de privacidad.', true);
    msg('email', 'Enviando el correo…');
    setBusy(forms.email, true);
    try {
      const c = await getClient();
      const captchaToken = await captcha.token();
      const { error } = await c.auth.signInWithOtp({ email, options: {
        ...(captchaToken ? { captchaToken } : {}),
        shouldCreateUser: true,
        emailRedirectTo: location.origin + location.pathname,
        data: { mayor_14: true, privacidad_aceptada: new Date().toISOString() },
      } });
      if (error) throw error;
      msg('email');
      $('acctTo').textContent = email;
      forms.code.reset();
      msg('code');
      show('code');
      sound.play('tick');
    } catch (err) {
      msg('email', explain(err, 'No se pudo enviar el correo. Revisa la dirección y vuelve a probar.'), true);
    } finally {
      setBusy(forms.email, false);
      captcha.reset(); // cada token vale una vez: se prepara otro para el siguiente envío
    }
  });

  forms.code.addEventListener('submit', async e => {
    e.preventDefault();
    const token = forms.code.elements.code.value.replace(/\D/g, '');
    if (token.length < 6) return msg('code', 'El código tiene 6 cifras.', true);
    msg('code', 'Comprobando…');
    setBusy(forms.code, true);
    try {
      const c = await getClient();
      const { data, error } = await c.auth.verifyOtp({ email, token, type: 'email' });
      if (error) throw error;
      msg('code');
      if (!sync && data.user) await signedIn(data.user);
      sound.play('fanfare');
    } catch (err) {
      msg('code', explain(err, 'No se pudo entrar. Vuelve a probar.'), true);
    } finally { setBusy(forms.code, false); }
  });
  $('acctBack').addEventListener('click', () => { msg('email'); show('email'); });

  $('acctOut').addEventListener('click', async () => {
    await sync?.flush();
    await client?.auth.signOut();
    signedOut();
    msg('email', 'Has cerrado sesión. Tus listas siguen en este dispositivo.');
  });

  $('acctDel').addEventListener('click', async () => {
    const b = $('acctDel');
    b.disabled = true;
    try {
      const { error } = await client.rpc('delete_my_account');
      if (error) throw error;
      sync?.stop(); sync = null;
      await client.auth.signOut({ scope: 'local' }).catch(() => {});
      signedOut();
      forms.in.querySelector('details').open = false;
      msg('email', 'Tu cuenta se ha borrado. Tus listas siguen en este dispositivo.');
    } catch (err) {
      msg('in', explain(err, 'No se pudo borrar la cuenta. Vuelve a probar en un momento.'), true);
    } finally { b.disabled = false; }
  });
}
