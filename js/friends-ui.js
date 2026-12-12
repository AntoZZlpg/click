// Pestaña «Amigos» de «Tu cuenta», la ventana de cada amigo y «Recomendar» desde la ficha.
// Solo se carga al entrar en una cuenta.
import { avatarSvg, bannerSvg } from './avatar.js';
import { esc, caseHTML, coverHTML } from './cover.js';
import { cleanCode, compareLists, explainFriend, nameOf } from './friends.js';
import { initChat } from './chat-ui.js';
import { REPORT_REASONS, explainChat, noticeText } from './chat.js';

const $ = id => document.getElementById(id);
const EMPTY = () => ({ friends: [], incoming: [], outgoing: [], blocked: [], notices: [], mod: null });
const LISTS = [['fav', 'Favoritos'], ['own', 'Los tiene'], ['done', 'Terminados']];
const CHUNK = 100; // ids por petición al catálogo, para que la dirección no sea enorme
const NOT_A_CODE = 'Un código de amigo es CK- y 8 cifras, por ejemplo CK-12345678.';

/**
 * api: friendsApi() · chat: chatApi() · me(): my_profile · tabs: { select, onShow } (de account-ui)
 * openGame(id): abre la ficha · onBadge(n): avisos sin ver (solicitudes y mensajes nuevos) para el botón de arriba
 */
export function initFriends({ api, chat, me, catalog, store, sound, tabs, openGame, onBadge, openDlg, closeDlg, onAddFriends = () => {}, every = 60000 }) {
  let data = EMPTY();
  let alive = false;   // hay sesión: lo que llegue después de cerrarla se tira
  let seq = 0;         // solo vale la última respuesta de my_friends
  let timer = null;
  // Ventana del amigo
  const dlg = $('friendDlg');
  let current = null;  // id del amigo abierto
  let fp = null;       // su perfil y sus listas
  let list = 'fav';
  let mode = 'ver';
  const games = new Map(); // juegos del catálogo ya traídos, por id
  let live = null;         // mensajes al momento (live.js)

  const face = p => `<span class="fr__face" aria-hidden="true">${avatarSvg(p?.avatar ?? {}, { size: 44 })}</span>`;
  const say = (text = '', error = false) => {
    const el = $('panAmigos').querySelector(':scope > [role="status"]');
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };
  const count = () => data.incoming.length + data.notices.length + data.friends.reduce((n, f) => n + (f.unread || 0), 0);

  // Avisos de moderación (arriba de «Tu cuenta») y el enlace a la página de moderación
  function renderNotices() {
    $('acctNotices').hidden = !data.notices.length;
    $('acctNotices').innerHTML = data.notices.map(n => `<li class="notice">
      <p>${esc(noticeText(n))}</p>
      <span class="notice__act">${n.kind === 'decision' && n.action !== 'levantar' ? '<a href="normas.html#reclamar" target="_blank" rel="noopener">Cómo reclamar</a>' : ''}
      <button class="btn btn--sm" type="button" data-seen="${esc(n.id)}">Entendido</button></span></li>`).join('');
    const mod = data.mod;
    const link = $('modLink');
    link.hidden = !mod?.moderator;
    if (!mod?.moderator) return;
    const n = mod.pending || 0;
    $('modText').textContent = mod.needs_2fa || !n ? 'Moderación' : `${n} ${n === 1 ? 'denuncia' : 'denuncias'}`;
    link.setAttribute('aria-label', mod.needs_2fa ? 'Moderación: hace falta la verificación en dos pasos'
      : `Moderación: ${n} ${n === 1 ? 'denuncia' : 'denuncias'} por revisar`);
    link.classList.toggle('is-busy', n > 0 && !mod.needs_2fa);
  }

  function render() {
    $('frInBox').hidden = !data.incoming.length;
    $('frIn').innerHTML = data.incoming.map(r => `<li class="fr__item" data-req="${r.id}" data-user="${esc(r.user)}">${face(r)}
      <span class="fr__who"><b>${esc(nameOf(r))}</b><span>${esc(r.code)}</span></span>
      <span class="fr__act"><button class="btn btn--sm" type="button" data-accept>Aceptar</button><button class="btn btn--quiet btn--sm" type="button" data-reject>Rechazar</button><button class="btn btn--quiet btn--sm" type="button" data-block>Bloquear</button></span></li>`).join('');
    $('frList').innerHTML = data.friends.map(f => `<li><button class="fr__row" type="button" data-friend="${esc(f.id)}">${face(f)}
      <span class="fr__who"><b>${esc(nameOf(f))}</b><span>${esc(f.code)}</span></span>
      ${f.unread ? `<span class="fr__new">${f.unread} sin leer</span>` : '<span></span>'}</button></li>`).join('');
    $('frEmpty').hidden = data.friends.length > 0;
    $('frOutBox').hidden = !data.outgoing.length;
    $('frOut').innerHTML = data.outgoing.map(r => `<li class="fr__item fr__item--plain" data-req="${r.id}">
      <span class="fr__who"><b>Esperando a ${esc(r.code)}</b><span>Saldrá en «Tus amigos» cuando acepte.</span></span>
      <span class="fr__act"><button class="btn btn--quiet btn--sm" type="button" data-cancel>Cancelar</button></span></li>`).join('');
    $('frBlockedBox').hidden = !data.blocked.length;
    $('frBlocked').innerHTML = data.blocked.map(b => `<li class="fr__item" data-user="${esc(b.id)}">${face(b)}
      <span class="fr__who"><b>${esc(nameOf(b))}</b></span>
      <span class="fr__act"><button class="btn btn--quiet btn--sm" type="button" data-unblock>Desbloquear</button></span></li>`).join('');
    renderNotices();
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
  // Al volver a la pestaña de la web, solicitudes y avisos al día sin esperar al siguiente repaso
  document.addEventListener('visibilitychange', () => { if (alive && document.visibilityState === 'visible') refresh(); });

  $('acctNotices').addEventListener('click', async e => {
    const b = e.target.closest('[data-seen]');
    if (!b) return;
    b.disabled = true;
    try {
      await chat.seen(Number(b.dataset.seen));
      sound.play('tick');
    } catch (err) {
      console.warn('No se pudo marcar el aviso', err);
    }
    await refresh();
  });

  // ---------- Denunciar un mensaje o un nombre ----------
  const rep = $('reportDlg');
  const repForm = $('reportForm');
  let reporting = null; // { kind: 'message' | 'name', friend, msg }
  $('reportReasons').insertAdjacentHTML('beforeend', REPORT_REASONS.map(([k, t]) =>
    `<label class="tick"><input type="radio" name="reason" value="${k}"> ${t}</label>`).join(''));
  const sayRep = (text = '', error = false) => {
    const el = repForm.querySelector(':scope > [role="status"]');
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };
  const sayFriend = (text = '', error = false) => {
    const el = $('frSay');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };
  function openReport(target) {
    reporting = target;
    repForm.reset();
    $('reportCount').textContent = '0/200';
    sayRep();
    const who = nameOf(target.friend);
    const m = target.msg;
    $('reportTitle').textContent = target.kind === 'name' ? `Denunciar el nombre de ${who}` : 'Denunciar un mensaje';
    $('reportWhat').textContent = target.kind === 'name' ? `Nombre: «${who}»`
      : `${who}: ${m.kind === 'game' ? `te recomienda ${games.get(String(m.game_id))?.title ?? 'un juego'}` : `«${m.body}»`}`;
    openDlg(rep);
    sound.play('open');
  }
  const closeRep = () => { if (rep.open) closeDlg(rep); reporting = null; };
  rep.addEventListener('cancel', e => { e.preventDefault(); closeRep(); });
  rep.addEventListener('click', e => { if (e.target === rep || e.target.closest('[data-close]')) closeRep(); });
  $('reportNote').addEventListener('input', () => { $('reportCount').textContent = `${$('reportNote').value.length}/200`; });
  repForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (!reporting) return;
    const reason = repForm.elements.reason.value;
    if (!reason) { sayRep('Elige un motivo.', true); repForm.querySelector('input[name="reason"]').focus(); return; }
    const note = $('reportNote').value.trim();
    const btn = repForm.querySelector('button[type="submit"]');
    const t = reporting;
    btn.disabled = true;
    sayRep('Enviando…');
    try {
      await (t.kind === 'name' ? chat.reportName(t.friend.id, reason, note) : chat.reportMessage(t.msg.id, reason, note));
      closeRep();
      sayFriend(`Denuncia enviada. La revisaremos pronto.${t.kind === 'message' ? ' Si te sigue molestando, puedes bloquearle en «Perfil».' : ''}`);
      sound.play('tick');
    } catch (err) {
      sayRep(explainChat(err), true);
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Recomendar un juego desde su ficha ----------
  const rec = $('recDlg');
  let recGame = null;
  const sent = new Set(); // amigos a los que ya se ha mandado este juego (mientras está abierta)
  const sayRec = (text = '', error = false) => {
    const el = rec.querySelector('.compare__body > [role="status"]');
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };
  function renderRec() {
    $('recList').innerHTML = data.friends.length
      ? data.friends.map(f => `<li><button class="fr__row" type="button" data-to="${esc(f.id)}"${sent.has(f.id) ? ' disabled' : ''}>${face(f)}
          <span class="fr__who"><b>${esc(nameOf(f))}</b><span>${esc(f.code)}</span></span>
          ${sent.has(f.id) ? '<span class="fr__sent">Enviado</span>' : '<span></span>'}</button></li>`).join('')
      : `<li class="fr__empty">Todavía no tienes amigos a los que recomendárselo.<button class="btn" type="button" data-add-friends>Añadir amigos</button></li>`;
  }
  async function recommend(game) {
    recGame = game;
    sent.clear();
    $('recTitle').textContent = `Recomendar ${game.title}`;
    sayRec();
    renderRec();
    if (!rec.open) openDlg(rec);
    sound.play('open');
  }
  const closeRec = () => { if (rec.open) closeDlg(rec); };
  rec.addEventListener('cancel', e => { e.preventDefault(); closeRec(); });
  rec.addEventListener('click', async e => {
    if (e.target === rec || e.target.closest('[data-close]')) return closeRec();
    if (e.target.closest('[data-add-friends]')) { rec.classList.remove('is-open'); rec.close(); onAddFriends(); return; }
    const b = e.target.closest('[data-to]');
    if (!b || !recGame) return;
    const f = data.friends.find(x => x.id === b.dataset.to);
    b.disabled = true;
    sayRec('Enviando…');
    try {
      await api.recommend(b.dataset.to, recGame.id);
      sent.add(b.dataset.to);
      renderRec();
      sayRec(`Se lo has recomendado a ${nameOf(f)}.`);
      sound.play('pop');
    } catch (err) {
      b.disabled = false;
      sayRec(explainFriend(err), true);
      if (err?.message === 'no_amigo') { await refresh(); renderRec(); }
    }
  });

  // ---------- Ventana del amigo ----------
  async function need(ids) {
    const want = [...new Set(ids.map(String))].filter(id => !games.has(id));
    const parts = [];
    for (let i = 0; i < want.length; i += CHUNK) parts.push(want.slice(i, i + CHUNK));
    const got = await Promise.all(parts.map(part => catalog.many(part).catch(err => { console.warn(err); return []; })));
    for (const g of got.flat()) games.set(String(g.id), g);
  }
  const tile = id => {
    const g = games.get(String(id));
    return g ? `<li><button class="fr__game" type="button" data-open="${esc(g.id)}" aria-label="${esc(g.title)}">${caseHTML(g, 'sm')}<span class="fr__gname" aria-hidden="true">${esc(g.title)}</span></button></li>` : '';
  };
  const grid = ids => {
    const html = ids.map(tile).join('');
    return html ? `<ul class="fr__grid">${html}</ul>` : '<p class="fr__none">Ninguno</p>';
  };
  const theirs = () => (fp?.lists?.[list] ?? []).map(String);
  const shelfIds = () => (mode === 'ver' ? theirs() : [...theirs(), ...store.list(list)]);

  function renderShelf() {
    const name = esc(nameOf(fp));
    for (const b of $('friendBody').querySelectorAll('[data-list]')) b.setAttribute('aria-pressed', String(b.dataset.list === list));
    for (const b of $('friendBody').querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    if (mode === 'ver') {
      $('frShelf').innerHTML = theirs().length ? grid(theirs()) : `<p class="fr__none">${name} no tiene juegos en esta lista todavía.</p>`;
      return;
    }
    const c = compareLists(store.list(list), theirs());
    const shown = ids => ids.filter(id => games.has(id));
    $('frShelf').innerHTML = [['both', 'Los dos', c.both], ['onlyThem', `Solo ${name}`, c.onlyThem], ['onlyMe', 'Solo tú', c.onlyMe]]
      .map(([key, title, ids]) => `<section class="fr__group" data-group="${key}"><h4>${title} <span>(${shown(ids).length})</span></h4>${grid(ids)}</section>`).join('');
  }

  function renderFriend() {
    const name = esc(nameOf(fp));
    $('friendTitle').textContent = nameOf(fp);
    $('friendBody').innerHTML = `
      <div class="ptabs fr__tabs" role="tablist" aria-label="Con ${name}">
        <button class="ptab" type="button" role="tab" id="frTabChat" aria-controls="frPanChat" aria-selected="true" data-ftab="Chat">Chat</button>
        <button class="ptab" type="button" role="tab" id="frTabPerfil" aria-controls="frPanPerfil" aria-selected="false" tabindex="-1" data-ftab="Perfil">Perfil</button>
      </div>
      <p class="acct__msg fr__say" role="status" id="frSay"></p>
      <div class="fr__pan chat" id="frPanChat" role="tabpanel" aria-labelledby="frTabChat"></div>
      <div class="fr__pan fr__profile" id="frPanPerfil" role="tabpanel" aria-labelledby="frTabPerfil" hidden>
      <div class="prof__card fr__card">
        <div class="prof__banner" aria-hidden="true">${bannerSvg(fp.banner)}</div>
        <div class="prof__face" aria-hidden="true">${avatarSvg(fp.avatar ?? {}, { size: 96 })}</div>
        <p class="prof__shown">${name}<span class="fr__code">${esc(fp.code)}</span></p>
      </div>
      ${fp.showcase?.length ? '<section class="fr__show" id="frShow"></section>' : ''}
      <section class="fr__lists">
        <h3>Sus listas</h3>
        <div class="fr__chips" role="group" aria-label="Qué lista">${LISTS.map(([k, t]) => `<button class="chip" type="button" data-list="${k}" aria-pressed="false">${t} <span>${(fp.lists?.[k] ?? []).length}</span></button>`).join('')}</div>
        <div class="fr__chips" role="group" aria-label="Cómo verla"><button class="chip" type="button" data-mode="ver" aria-pressed="true">Sus juegos</button><button class="chip" type="button" data-mode="comparar" aria-pressed="false">Comparar con los míos</button></div>
        <div id="frShelf"></div>
      </section>
      <div class="fr__danger">
        <details class="acct__danger" id="frRemoveBox"><summary>Quitar de amigos</summary>
          <p>Dejaréis de ver vuestras listas y recomendaciones. Podéis volver a ser amigos con el código.</p>
          <button class="btn btn--danger" type="button" data-remove>Quitar a ${name}</button></details>
        <details class="acct__danger" id="frBlockBox"><summary>Bloquear</summary>
          <p>No podrá enviarte solicitudes ni ver tu perfil. Puedes desbloquearlo en «Bloqueados».</p>
          <button class="btn btn--danger" type="button" data-block-friend>Bloquear a ${name}</button></details>
        <button class="btn btn--quiet btn--sm fr__report" type="button" data-report-name>Denunciar su nombre</button>
      </div>
      </div>`;
    renderShow();
    renderShelf();
  }
  function renderShow() {
    if ($('frShow')) $('frShow').innerHTML = `<h3>Sus 3 juegos</h3>${grid(fp.showcase)}`;
  }
  function selectTab(which, focus = false) {
    for (const t of ['Chat', 'Perfil']) {
      const on = t === which;
      $(`frTab${t}`).setAttribute('aria-selected', String(on));
      $(`frTab${t}`).tabIndex = on ? 0 : -1;
      $(`frPan${t}`).hidden = !on;
    }
    if (focus) $(`frTab${which}`).focus();
  }

  const chatUi = initChat({ chat, friends: api, me, store, sound, need, gameOf: id => games.get(String(id)),
    onReport: (friend, msg) => openReport({ kind: 'message', friend, msg }) });

  async function openFriend(id) {
    current = id; fp = null; list = 'fav'; mode = 'ver';
    chatUi.close();
    $('friendTitle').textContent = nameOf(data.friends.find(f => f.id === id));
    $('friendBody').innerHTML = '<p class="fr__loading" role="status">Cargando…</p>';
    if (!dlg.open) openDlg(dlg);
    sound.play('open');
    try {
      const p = await api.profile(id);
      if (current !== id || !alive) return;
      fp = p;
      renderFriend();
      chatUi.open({ id, name: p.name }, $('frPanChat')).then(() => { if (current === id) refresh(); }); // ya no están sin leer
      await need([...(p.showcase ?? []), ...theirs()]);
      if (current !== id || !alive) return;
      renderShow();
      renderShelf();
    } catch (err) {
      if (current !== id) return;
      $('friendBody').innerHTML = `<p class="fr__none" role="status">${esc(explainFriend(err))}</p>`;
      refresh();
    }
  }
  function closeFriend() {
    if (!dlg.open) return;
    closeDlg(dlg);
    current = null;
    chatUi.close();
    refresh();
  }
  dlg.addEventListener('cancel', e => { e.preventDefault(); closeFriend(); });
  dlg.addEventListener('keydown', e => {
    if (!e.target.matches?.('[data-ftab]') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    selectTab(e.target.dataset.ftab === 'Chat' ? 'Perfil' : 'Chat', true);
    sound.play('tick');
  });
  dlg.addEventListener('click', async e => {
    if (e.target === dlg || e.target.closest('[data-close]')) return closeFriend();
    const b = e.target.closest('button');
    if (!b || !fp) return;
    if (b.dataset.open) return openGame(b.dataset.open);
    if (b.dataset.ftab) { selectTab(b.dataset.ftab); sound.play('tick'); return; }
    if (b.matches('[data-report-name]')) return openReport({ kind: 'name', friend: fp });
    if (b.dataset.list || b.dataset.mode) {
      list = b.dataset.list ?? list;
      mode = b.dataset.mode ?? mode;
      sound.play('tick');
      renderShelf();
      const id = current;
      await need(shelfIds());
      if (id === current) renderShelf();
      return;
    }
    const remove = b.matches('[data-remove]');
    if (!remove && !b.matches('[data-block-friend]')) return;
    const who = nameOf(fp);
    b.disabled = true;
    try {
      await (remove ? api.remove(fp.id) : api.block(fp.id));
      closeFriend();
      say(remove ? `${who} ya no está en tus amigos.` : `Has bloqueado a ${who}.`);
    } catch (err) {
      b.disabled = false;
      b.insertAdjacentHTML('afterend', `<p class="acct__msg is-error" role="status">${esc(explainFriend(err))}</p>`);
    }
  });

  return {
    /** Empieza con la sesión. l: mensajes al momento (realtimeLive o uno de prueba). */
    load(l = null) {
      alive = true;
      live?.stop();
      live = l;
      live?.start({
        onInsert: row => { if (!chatUi.incoming(row)) refresh(); },
        onUpdate: row => chatUi.changed(row),
      });
      clearInterval(timer);
      timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, every);
      return refresh();
    },
    refresh,
    reset() {
      alive = false;
      seq++;
      clearInterval(timer);
      live?.stop();
      live = null;
      chatUi.reset();
      data = EMPTY();
      render();
      // Sin sesión no se queda nada del último amigo abierto
      current = null; fp = null; games.clear();
      for (const d of [dlg, $('recDlg'), rep]) if (d?.open) { d.classList.remove('is-open'); d.close(); }
      reporting = null;
      $('friendBody').innerHTML = '';
      $('frCode').value = '';
      $('frCode').removeAttribute('aria-invalid');
      say();
    },
    recommend,
  };
}
