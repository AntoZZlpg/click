// Pestaña «Amigos» de «Tu cuenta», la ventana de cada amigo y «Recomendar» desde la ficha.
// Solo se carga al entrar en una cuenta.
import { avatarSvg } from './avatar.js';
import { esc } from './cover.js';
import { cleanCode, explainFriend, nameOf } from './friends.js';

const $ = id => document.getElementById(id);
const EMPTY = () => ({ friends: [], incoming: [], outgoing: [], blocked: [] });
const NOT_A_CODE = 'Un código de amigo es CK- y 8 cifras, por ejemplo CK-12345678.';

/**
 * api: friendsApi() · tabs: { select, onShow } (de account-ui) · openGame(id): abre la ficha
 * onBadge(n): avisos sin ver (solicitudes y recomendaciones nuevas) para el botón de arriba
 */
export function initFriends({ api, catalog, store, sound, tabs, openGame, onBadge, openDlg, closeDlg, every = 120000 }) {
  let data = EMPTY();
  let alive = false;   // hay sesión: lo que llegue después de cerrarla se tira
  let seq = 0;         // solo vale la última respuesta de my_friends
  let timer = null;

  const face = p => `<span class="fr__face" aria-hidden="true">${avatarSvg(p?.avatar ?? {}, { size: 44 })}</span>`;
  const say = (text = '', error = false) => {
    const el = $('panAmigos').querySelector(':scope > [role="status"]');
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };
  const count = () => data.incoming.length + data.friends.reduce((n, f) => n + (f.unread || 0), 0);

  function render() {
    $('frInBox').hidden = !data.incoming.length;
    $('frIn').innerHTML = data.incoming.map(r => `<li class="fr__item" data-req="${r.id}" data-user="${esc(r.user)}">${face(r)}
      <span class="fr__who"><b>${esc(nameOf(r))}</b><span>${esc(r.code)}</span></span>
      <span class="fr__act"><button class="btn btn--sm" type="button" data-accept>Aceptar</button><button class="btn btn--quiet btn--sm" type="button" data-reject>Rechazar</button><button class="btn btn--quiet btn--sm" type="button" data-block>Bloquear</button></span></li>`).join('');
    $('frList').innerHTML = data.friends.map(f => `<li><button class="fr__row" type="button" data-friend="${esc(f.id)}">${face(f)}
      <span class="fr__who"><b>${esc(nameOf(f))}</b><span>${esc(f.code)}</span></span>
      ${f.unread ? `<span class="fr__new">${f.unread} ${f.unread === 1 ? 'nueva' : 'nuevas'}</span>` : '<span></span>'}</button></li>`).join('');
    $('frEmpty').hidden = data.friends.length > 0;
    $('frOutBox').hidden = !data.outgoing.length;
    $('frOut').innerHTML = data.outgoing.map(r => `<li class="fr__item fr__item--plain" data-req="${r.id}">
      <span class="fr__who"><b>Esperando a ${esc(r.code)}</b><span>Saldrá en «Tus amigos» cuando acepte.</span></span>
      <span class="fr__act"><button class="btn btn--quiet btn--sm" type="button" data-cancel>Cancelar</button></span></li>`).join('');
    $('frBlockedBox').hidden = !data.blocked.length;
    $('frBlocked').innerHTML = data.blocked.map(b => `<li class="fr__item" data-user="${esc(b.id)}">${face(b)}
      <span class="fr__who"><b>${esc(nameOf(b))}</b></span>
      <span class="fr__act"><button class="btn btn--quiet btn--sm" type="button" data-unblock>Desbloquear</button></span></li>`).join('');
    const n = count();
    $('tabBadge').hidden = !n;
    $('tabBadge').innerHTML = n ? `${n}<span class="sr-only"> ${n === 1 ? 'aviso' : 'avisos'}</span>` : '';
    onBadge(n);
  }

  async function refresh() {
    if (!alive) return;
    const mine = ++seq;
    try {
      const d = await api.list();
      if (!alive || mine !== seq) return;
      data = { ...EMPTY(), ...d };
      render();
    } catch (err) {
      console.warn('No se pudo traer la lista de amigos', err);
    }
  }

  // Cada acción: botón ocupado, mensaje, y la lista otra vez desde el servidor
  async function act(btn, run, done) {
    btn.disabled = true;
    try {
      await run();
      say(done);
      sound.play('tick');
    } catch (err) {
      say(explainFriend(err), true);
    } finally {
      btn.disabled = false;
      await refresh();
    }
  }

  $('frCode').addEventListener('input', () => $('frCode').removeAttribute('aria-invalid'));
  $('frAdd').addEventListener('submit', async e => {
    e.preventDefault();
    const input = $('frCode');
    const code = cleanCode(input.value);
    if (!code) {
      input.setAttribute('aria-invalid', 'true');
      say(NOT_A_CODE, true);
      input.focus();
      return;
    }
    const btn = $('frAdd').querySelector('button[type="submit"]');
    btn.disabled = true;
    say('Enviando…');
    try {
      const r = await api.add(code);
      input.value = '';
      say(r?.status === 'friends' ? 'Ya sois amigos: los dos os habíais enviado solicitud.' : 'Solicitud enviada. Cuando la acepte, saldrá en «Tus amigos».');
      sound.play(r?.status === 'friends' ? 'fanfare' : 'pop');
    } catch (err) {
      say(explainFriend(err), true);
      if (err?.message === 'codigo') input.setAttribute('aria-invalid', 'true');
    } finally {
      btn.disabled = false;
      await refresh();
    }
  });

  $('panAmigos').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const li = b.closest('li');
    if (b.matches('[data-accept]')) act(b, () => api.answer(Number(li.dataset.req), true), 'Ahora sois amigos.');
    else if (b.matches('[data-reject]')) act(b, () => api.answer(Number(li.dataset.req), false), 'Solicitud rechazada.');
    else if (b.matches('[data-block]')) act(b, () => api.block(li.dataset.user), 'Bloqueado. No podrá enviarte más solicitudes.');
    else if (b.matches('[data-cancel]')) act(b, () => api.cancel(Number(li.dataset.req)), 'Solicitud cancelada.');
    else if (b.matches('[data-unblock]')) act(b, () => api.unblock(li.dataset.user), 'Desbloqueado.');
    else if (b.matches('[data-friend]')) openFriend(b.dataset.friend);
  });

  tabs.onShow(name => { if (name === 'Amigos') refresh(); });

  // La ventana de cada amigo llega en la tarea siguiente
  function openFriend() {}

  return {
    load() {
      alive = true;
      clearInterval(timer);
      timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, every);
      return refresh();
    },
    refresh,
    reset() {
      alive = false;
      seq++;
      clearInterval(timer);
      data = EMPTY();
      render();
      $('frCode').value = '';
      $('frCode').removeAttribute('aria-invalid');
      say();
    },
    recommend() {},
  };
}
