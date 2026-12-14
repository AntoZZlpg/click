// El chat con un amigo, dentro de su ventana: mensajes, tarjetas de juegos, borrar,
// normas antes de escribir y mensajes nuevos al momento. Lo usa friends-ui.js.
import { esc, coverHTML } from './cover.js';
import { cleanText, chatProblem, CHAT_ERRORS, explainChat } from './chat.js';
import { nameOf } from './friends.js';

const $ = id => document.getElementById(id);
const PAGE = 50; // lo que trae cada vez la función conversation
const MY_LISTS = [['fav', 'Favoritos'], ['own', 'Lo tengo'], ['done', 'Terminados']];
const SEND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11.2 20.5 3.5l-7.7 17-2.4-6.9z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="m10.4 13.6 10.1-10.1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const DOTS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>';

const sameDay = (a, b) => a.toDateString() === b.toDateString();
const GROUP = 5 * 60e3; // mensajes seguidos de la misma persona en menos de 5 minutos van juntos
// Para empezar a hablar: solo rellenan la caja, no envían nada
const STARTERS = ['¡Hola! 👋', '¿A qué estás jugando?', '¿Jugamos luego?'];
const NEAR = 400;     // a partir de aquí se enseña cuánto queda (máximo 500)
function dayLabel(at) {
  const d = new Date(at);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return 'Hoy';
  if (sameDay(d, yesterday)) return 'Ayer';
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) }).replace('.', '');
}
const timeOf = at => new Date(at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

// ¿Sigue suspendida? («infinity» es para siempre)
const suspended = until => !!until && (until === 'infinity' || new Date(until) > new Date());
const lockedText = until => (until === 'infinity'
  ? 'Tu cuenta está suspendida para siempre: ya no puedes escribir en el chat.'
  : `Tu cuenta está suspendida hasta el ${new Date(until).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '')}. Mientras tanto no puedes escribir en el chat.`);

// Una fila tal como llega del tiempo real (la tabla messages) → como la da conversation
const fromRow = r => (r.deleted_at
  ? { id: r.id, mine: false, kind: r.kind, deleted: true, at: r.created_at }
  : { id: r.id, mine: false, kind: r.kind, body: r.body, game_id: r.game_id, deleted: false, at: r.created_at });

/**
 * chat: chatApi() · friends: friendsApi() (para recomendar) · me(): my_profile (normas y suspensión)
 * need(ids) / gameOf(id): juegos del catálogo de la ventana del amigo · onReport(amigo, mensaje): denunciar
 */
export function initChat({ chat, friends, me, store, sound, need, gameOf, onReport = null, every = 30000 }) {
  const root = $('friendBody');
  let friend = null;      // { id, name }
  let items = new Map();  // mensajes por id
  let more = false;       // hay mensajes anteriores sin traer
  let menu = null;        // mensaje con las opciones abiertas
  let state = null;       // { rules, until } de my_profile
  let token = 0;          // cada chat abierto; las respuestas de uno anterior se tiran
  let timer = null;
  let pickList = 'fav';
  let busy = false;
  let pinned = true;      // la lista está abajo del todo: lo nuevo se ve sin mover nada
  let unseen = 0;         // mensajes nuevos que han llegado mientras leías más arriba
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (pinned) toBottom(); }) : null;

  const name = () => esc(nameOf(friend));
  const add = list => { for (const m of list ?? []) items.set(m.id, m); };
  const sorted = () => [...items.values()].sort((a, b) => a.id - b.id);
  const oldest = () => Math.min(...items.keys());
  const say = (text = '', error = false) => {
    const el = $('chatSay') ?? $('chatLive');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };

  async function loadMe() {
    try {
      const p = await me();
      state = { rules: !!p?.rules_accepted, until: p?.suspended_until ?? null, held: !!p?.chat_held };
    } catch (err) {
      console.warn('No se pudo saber si aceptaste las normas', err);
      state ??= { rules: true, until: null, held: false }; // el servidor lo vuelve a comprobar al enviar
    }
  }

  function toBottom(smooth = false) {
    const list = $('chatList');
    if (!list) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off';
    list.scrollTo({ top: list.scrollHeight, behavior: smooth && !reduce ? 'smooth' : 'auto' });
  }
  function showNew() {
    const b = $('chatNew');
    if (!b) return;
    b.hidden = !unseen;
    b.textContent = unseen === 1 ? '1 mensaje nuevo' : `${unseen} mensajes nuevos`;
  }
  const canWrite = () => !!state && state.rules && !state.held && !suspended(state.until);

  function msgHTML(m, { cont = false, end = true, seen = false } = {}) {
    let inner;
    if (m.deleted) inner = '<p class="msg__bubble msg__bubble--gone">Mensaje borrado</p>';
    else if (m.kind === 'game') {
      const g = gameOf(m.game_id);
      inner = `<div class="msg__bubble msg__bubble--game"><span class="msg__label">${m.mine ? 'Le recomiendas' : 'Te recomienda'}</span>${g
        ? `<button class="msg__game" type="button" data-open="${esc(g.id)}">${coverHTML(g, 'sm')}<b>${esc(g.title)}</b></button>`
        : '<span>Un juego que ya no está en el catálogo</span>'}</div>`;
    } else inner = `<p class="msg__bubble">${esc(m.body)}</p>`;
    const acts = m.deleted ? ''
      : m.mine ? '<button class="btn btn--quiet btn--sm" type="button" data-del>Borrar mensaje</button>'
        : onReport ? '<button class="btn btn--quiet btn--sm" type="button" data-report>Denunciar</button>' : '';
    const open = menu === m.id;
    const time = `<time class="msg__meta${end ? '' : ' sr-only'}" datetime="${esc(m.at)}">${timeOf(m.at)}</time>`;
    return `<li class="msg msg--${m.mine ? 'mine' : 'theirs'}${cont ? ' msg--cont' : ''}${end ? ' msg--end' : ''}" data-msg="${m.id}">
      <div class="msg__main">${inner}${time}${seen ? '<span class="msg__seen">Visto</span>' : ''}</div>
      ${acts ? `<button class="msg__more" type="button" aria-expanded="${open}" aria-label="Opciones del mensaje">${DOTS}</button>
        <div class="msg__acts"${open ? '' : ' hidden'}>${acts}</div>` : ''}</li>`;
  }

  // stick: bajar al final; keep: no mover lo que se ve (al traer mensajes anteriores)
  function renderList({ stick = false, keep = false } = {}) {
    const list = $('chatList');
    if (!list) return;
    const fromBottom = list.scrollHeight - list.scrollTop;
    const rows = sorted();
    let html = more ? '<li class="chat__more"><button class="btn btn--quiet btn--sm" type="button" id="chatMore">Ver mensajes anteriores</button></li>' : '';
    if (!rows.length) {
      html += `<li class="chat__empty"><p>Todavía no os habéis escrito. Saluda a ${name()} o recomiéndale un juego.</p>${canWrite()
        ? `<div class="chat__starters">${STARTERS.map(t => `<button class="chip" type="button" data-starter>${esc(t)}</button>`).join('')}</div>` : ''}</li>`;
    }
    const seenId = Math.max(-1, ...rows.filter(m => m.mine && m.read && !m.deleted).map(m => m.id));
    const together = (a, b) => !!a && !!b && a.mine === b.mine && dayLabel(a.at) === dayLabel(b.at)
      && Math.abs(new Date(b.at) - new Date(a.at)) < GROUP;
    let last = '';
    rows.forEach((m, i) => {
      const d = dayLabel(m.at);
      if (d !== last) { html += `<li class="chat__day"><span>${esc(d)}</span></li>`; last = d; }
      html += msgHTML(m, { cont: together(rows[i - 1], m), end: !together(m, rows[i + 1]), seen: m.id === seenId });
    });
    list.innerHTML = html;
    if (keep) list.scrollTop = list.scrollHeight - fromBottom;
    else if (stick || pinned) { toBottom(); pinned = true; }
  }

  function renderFoot() {
    const foot = $('chatFoot');
    if (!foot || !state) return;
    if (suspended(state.until)) {
      foot.innerHTML = `<p class="chat__locked" id="chatLocked">${esc(lockedText(state.until))}</p>`;
      return;
    }
    if (state.held) {
      foot.innerHTML = `<p class="chat__locked" id="chatLocked">${esc(CHAT_ERRORS.en_revision)}</p>`;
      return;
    }
    if (!state.rules) {
      foot.innerHTML = `<div class="chat__rules" id="chatRules">
        <h3>Antes de escribir</h3>
        <ul>
          <li>Trata a los demás como quieres que te traten: nada de insultos ni burlas.</li>
          <li>No compartas datos personales: teléfono, dirección, colegio, redes ni dónde quedar.</li>
          <li>Si alguien te molesta, bloquéalo y denuncia el mensaje.</li>
        </ul>
        <p><a href="normas.html" target="_blank" rel="noopener">Leer las normas completas</a></p>
        <button class="btn" type="button" data-accept-rules>Acepto las normas</button>
        <p class="acct__msg" role="status" id="chatSay"></p>
      </div>`;
      return;
    }
    foot.innerHTML = `<form class="chat__form" id="chatForm" novalidate>
      <div class="chat__pick" id="chatPick" hidden>
        <div class="fr__chips" role="group" aria-label="De qué lista">${MY_LISTS.map(([k, t]) => `<button class="chip" type="button" data-pick-list="${k}" aria-pressed="${k === pickList}">${t}</button>`).join('')}</div>
        <ul class="chat__games" id="chatGames"></ul>
      </div>
      <div class="chat__row">
        <label class="sr-only" for="chatText">Mensaje para ${name()}</label>
        <textarea id="chatText" rows="1" maxlength="500" placeholder="Escribe a ${name()}…" autocomplete="off" enterkeyhint="send"></textarea>
        <button class="chat__send" type="submit" aria-label="Enviar">${SEND}</button>
      </div>
      <div class="chat__bar">
        <button class="btn btn--quiet btn--sm" type="button" data-pick aria-expanded="false" aria-controls="chatPick">Recomendar juego</button>
        <span class="chat__count" id="chatCount" aria-hidden="true">0/500</span>
      </div>
      <p class="acct__msg" role="status" id="chatSay"></p>
    </form>`;
  }

  async function renderPick() {
    const ids = store.list(pickList).map(String).slice(0, 60);
    const box = $('chatGames');
    if (!box) return;
    for (const b of root.querySelectorAll('[data-pick-list]')) b.setAttribute('aria-pressed', String(b.dataset.pickList === pickList));
    if (!ids.length) { box.innerHTML = '<li class="fr__none">No tienes juegos en esta lista. Márcalos en el catálogo.</li>'; return; }
    box.innerHTML = '<li class="fr__loading">Cargando…</li>';
    const t = token;
    await need(ids);
    if (t !== token || !$('chatGames')) return;
    $('chatGames').innerHTML = ids.map(gameOf).filter(Boolean).map(g => `<li><button class="chat__pickgame" type="button" data-rec-game="${esc(g.id)}" aria-label="Recomendar ${esc(g.title)}" title="${esc(g.title)}">${coverHTML(g, 'sm')}</button></li>`).join('');
  }
  function togglePick(force) {
    const box = $('chatPick');
    if (!box) return;
    const show = force ?? box.hidden;
    box.hidden = !show;
    root.querySelector('[data-pick]')?.setAttribute('aria-expanded', String(show));
    if (show) renderPick();
  }

  function autosize() {
    const ta = $('chatText');
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
    $('chatCount').textContent = `${ta.value.length}/500`;
    $('chatCount').classList.toggle('is-near', ta.value.length >= NEAR);
  }

  async function send() {
    const ta = $('chatText');
    if (!ta || busy) return;
    const problem = chatProblem(ta.value);
    if (problem) { say(CHAT_ERRORS[problem], true); ta.focus(); return; }
    const t = token;
    const btn = root.querySelector('.chat__send');
    busy = true;
    btn.disabled = true;
    try {
      const m = await chat.send(friend.id, cleanText(ta.value));
      if (t !== token) return;
      add([m]);
      ta.value = '';
      autosize();
      say();
      renderList({ stick: true });
      sound.play('pop');
    } catch (err) {
      if (t !== token) return;
      say(explainChat(err), true);
      if (['normas', 'suspendido', 'en_revision'].includes(err?.message)) { await loadMe(); renderFoot(); }
    } finally {
      busy = false;
      if (btn.isConnected) btn.disabled = false;
    }
  }

  async function recommend(id, b) {
    const t = token;
    b.disabled = true;
    say('Enviando…');
    try {
      const m = await friends.recommend(friend.id, id);
      await need([m.game_id]);
      if (t !== token) return;
      add([m]);
      togglePick(false);
      say();
      renderList({ stick: true });
      sound.play('pop');
    } catch (err) {
      if (t !== token) return;
      b.disabled = false;
      say(explainChat(err), true);
      if (['suspendido', 'en_revision'].includes(err?.message)) { await loadMe(); renderFoot(); }
    }
  }

  async function remove(id, b) {
    const t = token;
    b.disabled = true;
    try {
      await chat.remove(id);
      if (t !== token) return;
      const m = items.get(id);
      items.set(id, { id, mine: true, kind: m.kind, deleted: true, at: m.at });
      menu = null;
      renderList();
      sound.play('tick');
    } catch (err) {
      if (t !== token) return;
      b.disabled = false;
      say(explainChat(err), true);
    }
  }

  async function older(b) {
    const t = token;
    b.disabled = true;
    try {
      const page = await chat.page(friend.id, oldest());
      await need(page.filter(m => m.kind === 'game' && !m.deleted).map(m => m.game_id));
      if (t !== token) return;
      add(page);
      more = page.length >= PAGE;
      renderList({ keep: true });
    } catch (err) {
      if (t !== token) return;
      b.disabled = false;
      say(explainChat(err), true);
    }
  }

  // Por si el tiempo real se corta: cada medio minuto, lo último otra vez (sin repetir)
  async function poll() {
    if (!friend || document.visibilityState !== 'visible') return;
    const t = token;
    try {
      const page = await chat.page(friend.id);
      await need(page.filter(m => m.kind === 'game' && !m.deleted).map(m => m.game_id));
      if (t !== token) return;
      const before = JSON.stringify(sorted());
      add(page);
      if (JSON.stringify(sorted()) !== before) renderList();
    } catch (err) {
      console.warn('No se pudo actualizar el chat', err);
    }
  }

  root.addEventListener('click', async e => {
    if (!friend || !e.target.closest('#frPanChat')) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'chatMore') return older(b);
    if (b.id === 'chatNew') { unseen = 0; showNew(); pinned = true; return toBottom(true); }
    if (b.matches('[data-starter]')) {
      const ta = $('chatText');
      if (!ta) return;
      ta.value = b.textContent;
      autosize();
      ta.focus();
      return;
    }
    if (b.matches('[data-accept-rules]')) {
      b.disabled = true;
      try {
        await chat.acceptRules();
        state = { ...state, rules: true };
        renderFoot();
        renderList();
        $('chatText')?.focus();
        sound.play('tick');
      } catch (err) {
        b.disabled = false;
        say(explainChat(err), true);
      }
      return;
    }
    if (b.matches('[data-pick]')) return togglePick();
    if (b.dataset.pickList) { pickList = b.dataset.pickList; sound.play('tick'); return renderPick(); }
    if (b.dataset.recGame) return recommend(Number(b.dataset.recGame), b);
    const li = b.closest('[data-msg]');
    if (!li) return;
    const id = Number(li.dataset.msg);
    if (b.matches('.msg__more')) {
      menu = menu === id ? null : id;
      const open = menu === id;
      for (const x of root.querySelectorAll('.msg__more[aria-expanded="true"]')) { x.setAttribute('aria-expanded', 'false'); x.nextElementSibling.hidden = true; }
      b.setAttribute('aria-expanded', String(open));
      b.nextElementSibling.hidden = !open;
      if (open) b.nextElementSibling.querySelector('button')?.focus();
      return;
    }
    if (b.matches('[data-del]')) return remove(id, b);
    if (b.matches('[data-report]')) { menu = null; renderList(); onReport?.(friend, items.get(id)); }
  });
  root.addEventListener('submit', e => {
    if (e.target.id !== 'chatForm') return;
    e.preventDefault();
    send();
  });
  root.addEventListener('keydown', e => {
    if (e.target.id !== 'chatText' || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    $('chatForm').requestSubmit();
  });
  root.addEventListener('input', e => {
    if (e.target.id !== 'chatText') return;
    autosize();
    if ($('chatSay')?.classList.contains('is-error')) say();
  });

  function close() {
    friend = null;
    token++;
    clearInterval(timer);
    timer = null;
    items = new Map();
    menu = null;
    busy = false;
    unseen = 0;
    pinned = true;
    resize?.disconnect();
  }

  return {
    /** Abre el chat con un amigo en el panel (que ya está en la ventana). */
    async open(f, panel) {
      close();
      friend = f;
      const t = token;
      panel.innerHTML = `<div class="chat__view">
          <ol class="chat__list" id="chatList" aria-label="Mensajes con ${name()}"><li class="fr__loading">Cargando…</li></ol>
          <button class="chat__new" id="chatNew" type="button" hidden></button>
        </div>
        <p class="sr-only" role="status" id="chatLive"></p>
        <div class="chat__foot" id="chatFoot"></div>`;
      const list = $('chatList');
      list.addEventListener('scroll', () => {
        pinned = list.scrollHeight - list.scrollTop - list.clientHeight < 24;
        if (pinned && unseen) { unseen = 0; showNew(); }
      }, { passive: true });
      resize?.observe(list);
      try {
        const [page] = await Promise.all([chat.page(f.id), state ? null : loadMe()]);
        await need(page.filter(m => m.kind === 'game' && !m.deleted).map(m => m.game_id));
        if (t !== token) return;
        add(page);
        more = page.length >= PAGE;
        renderFoot();
        renderList({ stick: true });
      } catch (err) {
        if (t !== token) return;
        $('chatList').innerHTML = `<li class="fr__none">${esc(explainChat(err))}</li>`;
        return;
      }
      timer = setInterval(poll, every);
    },
    close,
    /** Un mensaje nuevo del tiempo real. true si es del chat abierto (y ya se enseña). */
    incoming(row) {
      if (!friend || row?.from_id !== friend.id) return false;
      if (items.has(row.id)) return true;
      const t = token;
      const m = fromRow(row);
      (async () => {
        if (m.kind === 'game' && !m.deleted) await need([m.game_id]);
        if (t !== token || items.has(m.id)) return;
        add([m]);
        const wasPinned = pinned;
        renderList();
        if (!wasPinned) { unseen++; showNew(); }
        $('chatLive').textContent = `${nameOf(friend)}: ${m.kind === 'game' ? `te recomienda ${gameOf(m.game_id)?.title ?? 'un juego'}` : m.body}`;
        sound.play('pop');
        chat.read(friend.id).catch(err => console.warn(err));
      })();
      return true;
    },
    /** Un mensaje que ha cambiado (lo ha borrado quien lo mandó). */
    changed(row) {
      if (!friend || !items.has(row?.id)) return;
      if (row.from_id === friend.id && row.deleted_at) {
        items.set(row.id, fromRow(row));
        renderList();
      } else if (row.to_id === friend.id && row.read_at && !items.get(row.id).read) {
        items.set(row.id, { ...items.get(row.id), read: true });
        renderList();
      }
    },
    reset() {
      close();
      state = null;
    },
  };
}
