// Ventana «Tu cuenta»: entrar con un código por correo (y, si está activada, el de la app
// de autenticación), verificación en dos pasos, cerrar sesión y borrar la cuenta.
// La biblioteca de Supabase (≈220 kB) solo se carga si abres la ventana o ya tenías sesión.
import { createSync, supabaseApi } from './account.js';
import { profileApi } from './profile.js';
import { friendsApi } from './friends.js';
import { createCaptcha } from './turnstile.js';
import { SITE_HOST } from './config.js';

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
  [/captcha-domain/, `Desde esta dirección no se puede entrar. Abre la web en ${SITE_HOST} y entra desde allí.`],
  [/captcha/i, 'La comprobación antibots ha fallado. Vuelve a probar.'],
  [/mfa_verification_failed|totp/i, 'Ese código no vale. Mira la app y escribe el que sale ahora.'],
  [/aal2|insufficient_aal/i, 'Para esto tienes que haber entrado con el código de la app. Cierra sesión y vuelve a entrar.'],
  [/rate limit|too many|429|security purposes/i, 'Se han pedido demasiados correos. Espera un rato y vuelve a probar.'],
  [/expired|invalid|otp/i, 'Ese código no vale o ha caducado. Revisa el último correo o pide otro.'],
  [/signups? not allowed/i, 'Ahora mismo no se pueden crear cuentas nuevas.'],
  [/fetch|network|load/i, 'No hay conexión con el servidor de cuentas. Prueba de nuevo en un momento.'],
];
const explain = (err, fallback) => AUTH_ERRORS.find(([re]) => re.test(`${err?.message ?? ''} ${err?.code ?? ''} ${err?.status ?? ''}`))?.[1] ?? fallback;

export function initAccount({ url, key, captchaKey = '', store, sound, wallet, catalog, openGame = () => {}, onSynced = () => {}, open: openDlg, close: closeDlg }) {
  const dlg = $('acctDlg');
  const btn = $('userBtn');
  const forms = { email: $('acctEmail'), code: $('acctCode'), mfa: $('acctMfa'), in: $('acctIn') };
  const storageKey = url ? `sb-${new URL(url).hostname.split('.')[0]}-auth-token` : '';
  let client = null;
  let sync = null;
  let email = '';
  let pendingMfa = false; // entró con el correo pero falta el código de la app
  let checking = null;
  let enrolling = null;   // factor que se está activando
  const captcha = createCaptcha({ siteKey: url ? captchaKey : '', el: $('acctCaptcha') });
  let profileUi = null;   // pestañas Perfil, Avatar y Tienda (profile-ui.js, se carga al entrar)
  let friendsUi = null;   // pestaña Amigos (friends-ui.js, se carga al entrar)
  const guestFace = btn.querySelector('svg').outerHTML;
  let who = '';           // correo de la cuenta, para la etiqueta del botón
  let alerts = 0;         // solicitudes y recomendaciones sin ver

  // Pestañas de la cuenta. Viven aquí y no en profile-ui.js: «Seguridad» (cerrar sesión,
  // borrar la cuenta) tiene que funcionar aunque no se pueda cargar lo demás.
  const TABS = ['Perfil', 'Amigos', 'Avatar', 'Tienda', 'Seguridad'];
  const tabWatchers = new Set();
  const tabs = {
    select(name, focus = false) {
      for (const t of TABS) {
        const on = t === name;
        $(`tab${t}`).setAttribute('aria-selected', String(on));
        $(`tab${t}`).tabIndex = on ? 0 : -1;
        $(`pan${t}`).hidden = !on;
      }
      if (focus) $(`tab${name}`).focus();
      for (const fn of tabWatchers) fn(name);
    },
    onShow: fn => tabWatchers.add(fn),
  };
  TABS.forEach((t, i) => {
    $(`tab${t}`).addEventListener('click', () => { tabs.select(t); sound.play('tick'); });
    $(`tab${t}`).addEventListener('keydown', e => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      tabs.select(TABS[(to + TABS.length) % TABS.length], true);
      sound.play('tick');
    });
  });
  // El avatar de la cuenta en el botón de arriba (o el de invitado); el aviso rojo se queda
  const setFace = svg => { btn.querySelector('svg').outerHTML = svg ?? guestFace; };
  const label = () => btn.setAttribute('aria-label', `Tu cuenta: ${who}${alerts ? `, ${alerts} ${alerts === 1 ? 'aviso' : 'avisos'}` : ''}`);
  function setBadge(n) {
    alerts = n;
    $('userBadge').hidden = !n;
    $('userBadge').textContent = n ? String(n) : '';
    if (sync) label();
  }

  const say = (box, text = '', error = false) => {
    const el = box.querySelector(':scope > [role="status"]');
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };
  const msg = (panel, text, error) => say(forms[panel], text, error);
  function show(panel) {
    for (const [k, el] of Object.entries(forms)) el.hidden = k !== panel;
    dlg.classList.toggle('acct--in', panel === 'in');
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
      // Fuera del aviso: dentro no se puede volver a llamar a la API de cuentas
      else if (session?.user && !sync) setTimeout(() => afterLogin(session.user), 0);
    });
    return client;
  }

  /** Tras el correo: si la cuenta tiene verificación en dos pasos y falta, pide el código de la app. */
  function afterLogin(user) {
    if (sync) return Promise.resolve(true);
    checking ??= (async () => {
      try {
        const { data } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
        if (data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2') {
          pendingMfa = true;
          btn.setAttribute('aria-label', 'Tu cuenta: falta el código de la app');
          show('mfa');
          return false;
        }
        await signedIn(user);
        return true;
      } finally { checking = null; }
    })();
    return checking;
  }

  async function refreshMfa() {
    const state = $('acctMfaState');
    try {
      const { data, error } = await client.auth.mfa.listFactors();
      if (error) throw error;
      const on = data.totp.length > 0;
      state.textContent = on ? 'Activada: al entrar te pedimos también el código de tu app.' : 'Desactivada.';
      $('acctMfaOffer').hidden = on || !!enrolling;
      $('acctMfaOffBox').hidden = !on;
      showDevices(data.totp);
      return data;
    } catch (err) {
      console.warn(err);
      state.textContent = 'No se pudo comprobar ahora.';
      return null;
    }
  }

  // Aparatos con la app: se puede quitar uno si queda otro (quitar el último es desactivar)
  const MAX_DEVICES = 5;
  const day = iso => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
  function showDevices(totp) {
    const list = $('acctMfaList');
    const devices = [...totp].sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
    list.replaceChildren(...devices.map((f, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = `Aparato ${i + 1}${f.created_at ? `, desde el ${day(f.created_at)}` : ''}`;
      li.append(name);
      if (devices.length > 1) {
        const b = document.createElement('button');
        Object.assign(b, { type: 'button', className: 'btn btn--quiet btn--sm', textContent: 'Quitar' });
        b.setAttribute('aria-label', `Quitar el aparato ${i + 1}`);
        b.addEventListener('click', () => removeDevice(f.id, b));
        li.append(b);
      }
      return li;
    }));
    $('acctMfaDevices').hidden = !devices.length || !!enrolling;
    $('acctMfaAdd').hidden = devices.length >= MAX_DEVICES;
  }
  async function removeDevice(id, b) {
    b.disabled = true;
    try {
      const { error } = await client.auth.mfa.unenroll({ factorId: id });
      if (error) throw error;
      await refreshMfa();
      msg('in', 'Aparato quitado. Su app ya no sirve para entrar.');
    } catch (err) {
      b.disabled = false;
      msg('in', explain(err, 'No se pudo quitar. Vuelve a probar.'), true);
    }
  }

  async function signedIn(user) {
    if (sync) return;
    pendingMfa = false;
    btn.classList.add('is-in');
    who = user.email;
    label();
    $('acctWho').textContent = user.email;
    show('in');
    sync = createSync({ store, api: supabaseApi(client, user.id) });
    refreshMfa();
    try {
      await sync.start();
      onSynced();
    } catch (err) {
      console.warn('No se pudieron traer tus listas', err);
      msg('in', 'No se pudieron traer tus listas ahora. Lo que cambies se guardará cuando vuelva la conexión.', true);
    }
    const api = profileApi(client);
    try {
      await wallet.signIn(api);
    } catch (err) {
      console.warn('No se pudieron traer tus monedas', err);
    }
    try {
      const { initProfile } = await import('./profile-ui.js');
      if (!sync) return; // cerró sesión mientras tanto
      profileUi ??= initProfile({ api, wallet, catalog, store, sound, tabs, onAvatar: setFace });
      await profileUi.load();
    } catch (err) {
      console.warn('No se pudo cargar el perfil', err);
      msg('in', 'No se pudo cargar tu perfil ahora. Prueba a recargar la página.', true);
    }
    try {
      const [{ initFriends }, { chatApi }, { realtimeLive }] = await Promise.all([import('./friends-ui.js'), import('./chat.js'), import('./live.js')]);
      if (!sync) return;
      friendsUi ??= initFriends({ api: friendsApi(client), chat: chatApi(client), me: () => api.mine(), catalog, store, sound, tabs, openGame, onBadge: setBadge, openDlg, closeDlg, onAddFriends: openFriends });
      // Las pruebas cambian el tiempo real de Supabase por uno falso
      await friendsUi.load(window.__CLICK_LIVE__ ?? realtimeLive(client, user.id));
    } catch (err) {
      console.warn('No se pudieron cargar los amigos', err);
    }
  }
  function signedOut() {
    sync?.stop(); sync = null;
    wallet.signOut();
    profileUi?.reset();
    friendsUi?.reset();
    setBadge(0);
    who = '';
    setFace(null);
    tabs.select('Perfil');
    pendingMfa = false;
    enrolling = null;
    $('acctEnroll').hidden = true;
    btn.classList.remove('is-in');
    btn.setAttribute('aria-label', 'Tu cuenta: sin entrar');
    show('email');
  }

  // «Tu cuenta» en la pestaña Amigos, encima de lo que haya abierto (la ficha de un juego)
  function openFriends() {
    if (dlg.open) dlg.close();
    openDlg(dlg);
    tabs.select('Amigos', true);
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
      getClient().then(c => c.auth.getSession()).then(async ({ data }) => {
        if (!fromLink) return;
        cleanUrl();
        if (data?.session) { openDlg(dlg); if (await afterLogin(data.session.user)) sound.play('fanfare'); }
        else { openDlg(dlg); show('email'); msg('email', 'Ese enlace ya no vale o ha caducado. Pide otro correo.', true); }
      }).catch(err => console.warn(err));
    }
  }

  btn.addEventListener('click', () => {
    openDlg(dlg);
    sound.play('open');
    if (!sync) show(pendingMfa ? 'mfa' : forms.code.hidden ? 'email' : 'code');
    if (!sync && !pendingMfa) captcha.warm();
    if (sync) friendsUi?.refresh();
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
      const full = data.user ? await afterLogin(data.user) : false;
      sound.play(full ? 'fanfare' : 'tick');
    } catch (err) {
      msg('code', explain(err, 'No se pudo entrar. Vuelve a probar.'), true);
    } finally { setBusy(forms.code, false); }
  });
  $('acctBack').addEventListener('click', () => { msg('email'); show('email'); });

  // Segundo paso al entrar: el código de la app
  forms.mfa.addEventListener('submit', async e => {
    e.preventDefault();
    const code = forms.mfa.elements.code.value.replace(/\D/g, '');
    if (code.length !== 6) return msg('mfa', 'El código de la app tiene 6 cifras.', true);
    msg('mfa', 'Comprobando…');
    setBusy(forms.mfa, true);
    try {
      const c = await getClient();
      const { data: list, error: listError } = await c.auth.mfa.listFactors();
      if (listError) throw listError;
      if (!list.totp.length) throw new Error('No hay ninguna app de autenticación activada');
      // Con varios aparatos no hace falta elegir: se prueba el código con cada uno
      let error = null;
      for (const factor of list.totp) {
        ({ error } = await c.auth.mfa.challengeAndVerify({ factorId: factor.id, code }));
        if (!error || !/mfa_verification_failed|invalid.*code/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) break;
      }
      if (error) throw error;
      msg('mfa');
      forms.mfa.reset();
      const { data: { session } } = await c.auth.getSession();
      if (session?.user) await signedIn(session.user);
      sound.play('fanfare');
    } catch (err) {
      msg('mfa', explain(err, 'No se pudo comprobar el código. Vuelve a probar.'), true);
    } finally { setBusy(forms.mfa, false); }
  });
  $('acctMfaCancel').addEventListener('click', async () => {
    await client?.auth.signOut({ scope: 'local' }).catch(() => {});
    signedOut();
    msg('email');
  });

  // Activar la verificación en dos pasos: QR para la app y un código para confirmar
  const enrollForm = $('acctEnrollForm');
  let adding = false; // añadiendo otro aparato (ya había uno)
  async function startEnroll(b) {
    b.disabled = true;
    msg('in');
    try {
      // Un intento anterior a medias deja un factor sin verificar: se quita antes de empezar
      const { data: list } = await client.auth.mfa.listFactors();
      for (const f of list?.all ?? []) if (f.status !== 'verified') await client.auth.mfa.unenroll({ factorId: f.id });
      // Supabase no deja repetir el nombre: CLICK!, CLICK! 2, CLICK! 3…
      const taken = new Set((list?.all ?? []).filter(f => f.status === 'verified').map(f => f.friendly_name));
      let n = 1;
      while (taken.has(n === 1 ? 'CLICK!' : `CLICK! ${n}`)) n++;
      adding = taken.size > 0;
      const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: n === 1 ? 'CLICK!' : `CLICK! ${n}` });
      if (error) throw error;
      enrolling = data.id;
      $('acctMfaDevices').hidden = true;
      $('acctQr').src = data.totp.qr_code;
      $('acctSecret').textContent = data.totp.secret;
      enrollForm.reset();
      say(enrollForm);
      $('acctMfaOffer').hidden = true;
      $('acctEnroll').hidden = false;
      enrollForm.elements.code.focus();
    } catch (err) {
      msg('in', explain(err, adding ? 'No se pudo empezar a añadirlo. Vuelve a probar.' : 'No se pudo empezar a activarla. Vuelve a probar.'), true);
    } finally { b.disabled = false; }
  }
  $('acctMfaOn').addEventListener('click', () => startEnroll($('acctMfaOn')));
  $('acctMfaAdd').addEventListener('click', () => startEnroll($('acctMfaAdd')));
  enrollForm.addEventListener('submit', async e => {
    e.preventDefault();
    const code = enrollForm.elements.code.value.replace(/\D/g, '');
    if (code.length !== 6) return say(enrollForm, 'El código de la app tiene 6 cifras.', true);
    say(enrollForm, 'Comprobando…');
    setBusy(enrollForm, true);
    try {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId: enrolling, code });
      if (error) throw error;
      enrolling = null;
      $('acctEnroll').hidden = true;
      await refreshMfa();
      msg('in', adding ? 'Aparato añadido. Al entrar vale el código de cualquiera de tus aparatos.'
        : 'Verificación en dos pasos activada. La próxima vez que entres te pediremos el código de la app.');
      sound.play('fanfare');
    } catch (err) {
      say(enrollForm, explain(err, 'No se pudo activar. Vuelve a probar.'), true);
    } finally { setBusy(enrollForm, false); }
  });
  $('acctEnrollCancel').addEventListener('click', async () => {
    const id = enrolling;
    enrolling = null;
    $('acctEnroll').hidden = true;
    if (id) await client.auth.mfa.unenroll({ factorId: id }).catch(() => {});
    refreshMfa();
  });
  $('acctMfaOff').addEventListener('click', async () => {
    const b = $('acctMfaOff');
    b.disabled = true;
    try {
      const { data, error } = await client.auth.mfa.listFactors();
      if (error) throw error;
      for (const f of data.totp) {
        const { error: offError } = await client.auth.mfa.unenroll({ factorId: f.id });
        if (offError) throw offError;
      }
      $('acctMfaOffBox').open = false;
      await refreshMfa();
      msg('in', 'Verificación en dos pasos desactivada.');
    } catch (err) {
      msg('in', explain(err, 'No se pudo desactivar. Vuelve a probar.'), true);
    } finally { b.disabled = false; }
  });

  $('acctOut').addEventListener('click', async () => {
    await sync?.flush();
    await client?.auth.signOut();
    signedOut();
    msg('email', 'Has cerrado sesión. Tus listas siguen en este dispositivo.');
  });

  $('acctOutAll').addEventListener('click', async () => {
    await sync?.flush();
    const { error } = await client.auth.signOut({ scope: 'global' });
    if (error) return msg('in', explain(error, 'No se pudo cerrar la sesión en todos los dispositivos. Vuelve a probar.'), true);
    signedOut();
    msg('email', 'Has cerrado sesión en todos tus dispositivos. Tus listas siguen en este dispositivo.');
  });

  $('acctExport').addEventListener('click', async () => {
    const b = $('acctExport'), box = $('acctData');
    b.disabled = true;
    say(box, 'Preparando el archivo…');
    try {
      const { data, error } = await client.rpc('export_my_data');
      if (error) throw error;
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `click-mis-datos-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      say(box, 'Archivo descargado. Guárdalo en un sitio seguro: lleva tu correo y tus mensajes.');
    } catch (err) {
      say(box, explain(err, 'No se pudieron descargar tus datos. Vuelve a probar en un momento.'), true);
    } finally { b.disabled = false; }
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
      $('acctDelBox').open = false;
      msg('email', 'Tu cuenta se ha borrado. Tus listas siguen en este dispositivo.');
    } catch (err) {
      msg('in', explain(err, 'No se pudo borrar la cuenta. Vuelve a probar en un momento.'), true);
    } finally { b.disabled = false; }
  });

  return {
    signedIn: () => !!sync && !!friendsUi,
    recommend: game => friendsUi?.recommend(game),
  };
}
