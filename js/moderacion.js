// Página de moderación: la cola de denuncias y las decisiones. Solo funciona para quien está
// en la tabla «moderators» y ha entrado con la verificación en dos pasos (lo comprueba el servidor:
// supabase/migrations/0010). Usa la misma sesión que la web (misma storageKey).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { avatarSvg } from './avatar.js';
import { esc } from './cover.js';
import { REPORT_REASONS, explainChat, day } from './chat.js';
import { createCatalog } from './catalog.js';
import { gameHash } from './links.js';
import { cleanCode, FRIEND_ERRORS } from './friends.js';

const LIB = 'vendor/supabase-2.120.0.js';
const $ = id => document.getElementById(id);

const REASONS = [...REPORT_REASONS, ['nombre', 'Nombre inapropiado']];
const REASON = Object.fromEntries(REASONS);
const ACTIONS = [
  ['descartar', 'Descartar (no pasa nada)'],
  ['avisar', 'Avisar'],
  ['borrar', 'Borrar el mensaje'],
  ['renombrar', 'Cambiar su nombre a «Jugador»'],
  ['suspender7', 'Suspender 7 días'],
  ['suspender', 'Suspender para siempre'],
];
const DONE = { avisar: 'Aviso', borrar: 'Mensaje borrado', renombrar: 'Nombre cambiado', suspender7: 'Suspensión de 7 días', suspender: 'Suspensión para siempre', levantar: 'Suspensión levantada' };
const when = d => new Date(d).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace('.', '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function loadLib() {
  return new Promise((resolve, reject) => {
    if (window.supabase?.createClient) return resolve(window.supabase);
    const s = document.createElement('script');
    s.src = LIB;
    s.onload = () => resolve(window.supabase);
    s.onerror = () => reject(new Error('fetch'));
    document.head.append(s);
  });
}

function state(html) {
  $('modState').hidden = false;
  $('modState').innerHTML = html;
  $('modCount').hidden = true;
  $('modQueue').innerHTML = '';
}

let client = null;
let queue = [];

const rpc = async (fn, args) => {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw error;
  return data;
};

function suspension(t) {
  if (!t.suspended_until) return '';
  const forever = t.suspended_until === 'infinity' || new Date(t.suspended_until).getFullYear() > 9000;
  return `<p class="mod__susp">${forever ? 'Suspendido para siempre' : `Suspendido hasta el ${esc(day(t.suspended_until))}`}
    <button class="btn btn--quiet btn--sm" type="button" data-lift>Levantar suspensión</button></p>`;
}

function line(m, reported, who) {
  const text = m.deleted ? '<i>Mensaje borrado</i>'
    : m.kind === 'game' ? `<span data-game="${esc(m.game_id)}">Recomienda un juego (<a href="./#juego/${esc(m.game_id)}" target="_blank" rel="noopener">n.º ${esc(m.game_id)}</a>)</span>`
    : esc(m.body ?? '');
  return `<li class="${reported ? 'is-reported' : ''}"><b>${esc(who)}</b> <span>${text}</span> <time>${esc(when(m.at))}</time></li>`;
}

function context(r) {
  const s = r.snapshot ?? {};
  if (r.kind !== 'message' || !s.message) return `<p class="mod__name">Nombre denunciado: <b>«${esc(s.target?.name ?? r.target.name ?? 'Jugador')}»</b></p>`;
  const target = r.target.name || 'Jugador';
  const msgs = [...(s.context ?? []), { ...s.message, reported: true }].sort((a, b) => a.id - b.id);
  return `<ol class="mod__ctx" aria-label="Conversación">${msgs.map(m =>
    line(m, m.reported, m.reported || !m.mine_reporter ? target : 'Quien denuncia')).join('')}</ol>`;
}

function article(r) {
  const t = r.target;
  const actions = ACTIONS.filter(([k]) => k !== 'borrar' || r.kind === 'message');
  const reason = r.kind === 'name' ? 'nombre' : r.reason;
  return `<article class="mod__item" data-report="${esc(r.id)}" aria-labelledby="modH${esc(r.id)}">
    <header class="mod__head">
      <span class="mod__face" aria-hidden="true">${avatarSvg(t.avatar ?? {}, { size: 48 })}</span>
      <div>
        <h2 id="modH${esc(r.id)}">${esc(t.name || 'Jugador')} <span>${esc(t.code ?? '')}</span></h2>
        <p class="mod__meta">${r.kind === 'name' ? 'Su nombre' : 'Un mensaje'} · ${esc(REASON[r.reason] ?? r.reason)} · ${esc(when(r.created_at))}</p>
      </div>
    </header>
    <div class="mod__lift">${suspension(t)}</div>
    ${t.chat_held ? '<p class="mod__held">Chat en pausa: 3 personas lo han denunciado en 24 horas. Vuelve solo cuando revises todas sus denuncias.</p>' : ''}
    ${r.note ? `<p class="mod__note">«${esc(r.note)}»</p>` : ''}
    ${context(r)}
    ${r.others ? `<p class="mod__others">${plural(r.others, 'denuncia más', 'denuncias más')} de esta persona</p>` : ''}
    ${r.history?.length ? `<details class="mod__hist"><summary>Historial (${r.history.length})</summary><ul>${r.history.map(h =>
      `<li>${esc(DONE[h.action] ?? h.action)} · ${esc(REASON[h.reason] ?? h.reason ?? '')} · ${esc(when(h.at))}</li>`).join('')}</ul></details>` : '<p class="mod__meta">Sin decisiones anteriores.</p>'}
    <form class="mod__form" novalidate>
      <label class="pick"><span class="pick__label">Qué hacer</span>
        <select name="action"><option value="">Elige qué hacer</option>${actions.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label class="pick"><span class="pick__label">Por</span>
        <select name="reason">${REASONS.map(([k, v]) => `<option value="${k}"${k === reason ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <button class="btn btn--sm" type="submit">Aplicar</button>
      <p class="acct__msg mod__say" role="status"></p>
    </form>
  </article>`;
}

// Los juegos recomendados salen primero con su número; luego se pone el título del catálogo
async function gameTitles() {
  const spans = [...$('modQueue').querySelectorAll('[data-game]')];
  if (!spans.length) return;
  try {
    const games = await createCatalog({ url: SUPABASE_URL, key: SUPABASE_KEY }).many(spans.map(el => el.dataset.game));
    const by = new Map(games.map(g => [String(g.id), g]));
    for (const el of spans) {
      const g = by.get(el.dataset.game);
      if (g) el.innerHTML = `Recomienda «${esc(g.title)}» (<a href="./${esc(gameHash(g))}" target="_blank" rel="noopener">ver ficha</a>)`;
    }
  } catch (err) {
    console.warn('No se pudieron traer los títulos de los juegos', err);
  }
}

function count() {
  const n = queue.length;
  $('modCount').hidden = false;
  $('modCount').textContent = n ? `${plural(n, 'denuncia', 'denuncias')} por revisar, de la más antigua a la más nueva.` : 'No hay denuncias por revisar.';
}

function render() {
  $('modState').hidden = true;
  count();
  $('modQueue').innerHTML = queue.map(article).join('');
  gameTitles();
}

const say = (form, text = '', error = false) => {
  const el = form.querySelector('[role="status"]');
  el.textContent = text;
  el.classList.toggle('is-error', error);
};

$('modQueue').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const art = form.closest('[data-report]');
  const id = Number(art.dataset.report);
  const action = form.elements.action.value;
  const reason = form.elements.reason.value;
  if (!action) { say(form, 'Elige qué hacer.', true); form.elements.action.focus(); return; }
  // Suspender para siempre: se confirma en la misma tarjeta
  if (action === 'suspender' && !form.dataset.sure) {
    say(form);
    form.querySelector('[data-sure]')?.remove();
    form.insertAdjacentHTML('beforeend', `<p class="mod__sure" data-sure>¿Seguro? No podrá chatear ni pedir amistad nunca más.
      <button class="btn btn--danger btn--sm" type="button" data-confirm>Sí, suspender para siempre</button></p>`);
    form.querySelector('[data-confirm]').focus();
    return;
  }
  const btns = form.querySelectorAll('button, select');
  btns.forEach(b => { b.disabled = true; });
  say(form, 'Aplicando…');
  try {
    await rpc('mod_resolve', { p_report: id, p_action: action, p_reason: reason });
    queue = queue.filter(r => r.id !== id);
    art.remove();
    count();
    // El servidor cierra también las demás denuncias del mismo mensaje o nombre: se pide la cola otra vez
    try {
      const fresh = await rpc('mod_queue') ?? [];
      const ids = new Set(fresh.map(r => r.id));
      for (const el of $('modQueue').querySelectorAll('[data-report]')) if (!ids.has(Number(el.dataset.report))) el.remove();
      queue = queue.filter(r => ids.has(r.id));
      count();
    } catch { /* se queda la lista que había; al aplicar sobre una ya cerrada saldrá el aviso */ }
  } catch (err) {
    btns.forEach(b => { b.disabled = false; });
    say(form, explainChat(err), true);
  } finally {
    delete form.dataset.sure;
  }
});

$('modQueue').addEventListener('change', e => {
  // Cambiar de decisión quita la confirmación pendiente
  if (e.target.name !== 'action') return;
  e.target.form.querySelector('[data-sure]')?.remove();
});

$('modQueue').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const art = b.closest('[data-report]');
  if (b.matches('[data-confirm]')) {
    const form = b.closest('form');
    form.dataset.sure = '1';
    form.requestSubmit();
    return;
  }
  if (b.matches('[data-lift]')) {
    const r = queue.find(x => x.id === Number(art.dataset.report));
    b.disabled = true;
    try {
      await rpc('mod_lift', { p_user: r.target.id, p_reason: 'revision' });
      // La misma persona puede salir en varias denuncias
      for (const x of queue) if (x.target.id === r.target.id) x.target.suspended_until = null;
      for (const el of $('modQueue').querySelectorAll('[data-report]')) {
        const x = queue.find(q => q.id === Number(el.dataset.report));
        if (x?.target.id === r.target.id) el.querySelector('.mod__lift').innerHTML = '<p class="mod__susp" role="status">Suspensión levantada.</p>';
      }
    } catch (err) {
      b.disabled = false;
      b.insertAdjacentHTML('afterend', `<span class="acct__msg is-error" role="status">${esc(explainChat(err))}</span>`);
    }
  }
});

// ---------- Equipo de moderación ----------
const TEAM_ERRORS = {
  codigo: FRIEND_ERRORS.codigo,
  ya_moderador: 'Esa persona ya está en el equipo.',
  muchos_moderadores: 'El equipo ya tiene 10 personas. Quita a alguien antes de añadir a otra.',
  eres_tu: 'No puedes quitarte a ti del equipo.',
  no_existe: 'Esa persona ya no estaba en el equipo.',
};
const teamError = err => TEAM_ERRORS[err?.message] ?? explainChat(err);
let team = [];
let removing = null; // id de quien se va a quitar (pide confirmación)

function renderTeam() {
  $('modTeamList').innerHTML = team.map(m => {
    const who = esc(m.name || 'Jugador');
    const ask = removing === m.id
      ? `<span class="mod__sure">¿Quitar a ${who} del equipo?
          <button class="btn btn--sm" type="button" data-remove-yes="${esc(m.id)}">Sí, quitar</button>
          <button class="btn btn--quiet btn--sm" type="button" data-remove-no>No</button></span>`
      : (m.me ? '' : `<button class="btn btn--quiet btn--sm" type="button" data-remove="${esc(m.id)}">Quitar</button>`);
    return `<li>
      <span class="mod__face" aria-hidden="true">${avatarSvg(m.avatar ?? {}, { size: 40 })}</span>
      <span class="mod__who"><b>${who}${m.me ? ' (tú)' : ''}</b> <span class="mod__meta">${esc(m.code ?? '')}</span>
        ${m.two_step ? '' : '<span class="mod__meta mod__warn">Aún no puede moderar hasta que active la verificación en dos pasos.</span>'}</span>
      ${ask}
    </li>`;
  }).join('');
}

async function showTeam() {
  try {
    team = await rpc('mod_list') ?? [];
  } catch {
    return;
  }
  renderTeam();
  $('modTeam').hidden = false;
}

$('modTeamAdd').addEventListener('submit', async e => {
  e.preventDefault();
  const input = e.target.elements.code;
  const btn = e.target.querySelector('button[type="submit"]');
  const say = (text, error = false) => { $('modTeamSay').textContent = text; $('modTeamSay').classList.toggle('is-error', error); };
  const code = cleanCode(input.value);
  if (!code) return say(TEAM_ERRORS.codigo, true);
  btn.disabled = true;
  say('Añadiendo…');
  try {
    await rpc('mod_add', { p_code: code });
    team = await rpc('mod_list') ?? team;
    renderTeam();
    const who = team.find(m => m.code === code);
    input.value = '';
    say(`${who?.name || 'Esa persona'} ya está en el equipo.`);
  } catch (err) {
    say(teamError(err), true);
  } finally {
    btn.disabled = false;
  }
});

$('modTeamList').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.remove) { removing = b.dataset.remove; renderTeam(); $('modTeamList').querySelector('[data-remove-yes]')?.focus(); return; }
  if (b.hasAttribute('data-remove-no')) { removing = null; renderTeam(); return; }
  if (b.dataset.removeYes) {
    b.disabled = true;
    try {
      await rpc('mod_remove', { p_user: b.dataset.removeYes });
      team = team.filter(m => m.id !== b.dataset.removeYes);
      $('modTeamSay').textContent = '';
    } catch (err) {
      $('modTeamSay').textContent = teamError(err);
      $('modTeamSay').classList.add('is-error');
    }
    removing = null;
    renderTeam();
  }
});

async function showErrors() {
  let list;
  try {
    list = await rpc('mod_errors') ?? [];
  } catch {
    return;
  }
  const box = $('modErrors');
  box.querySelector('ul').innerHTML = list.length
    ? list.map(e => `<li><span class="mod__err">${esc(e.message)}</span>
        <span class="mod__meta"><b>${e.count === 1 ? '1 vez' : `${Number(e.count)} veces`}</b> en <code>${esc(e.page)}</code>, la última el ${esc(when(e.last_at))}</span></li>`).join('')
    : '<li class="mod__meta">Ningún error en los últimos 7 días.</li>';
  box.hidden = false;
}

async function start() {
  if (!SUPABASE_URL) return state('Las cuentas no están disponibles. <a href="./">Volver a CLICK!</a>');
  let session = null;
  try {
    const lib = await loadLib();
    const storageKey = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
    client = lib.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey } });
    session = (await client.auth.getSession()).data.session;
  } catch {
    return state('No hay conexión con el servidor. Prueba de nuevo en un momento.');
  }
  if (!session) return state('Entra en tu cuenta en la <a href="./">página principal</a> y vuelve aquí.');
  const need2fa = 'Activa la verificación en dos pasos en Tu cuenta → Seguridad y vuelve a entrar con el código de la app. <a href="./">Ir a CLICK!</a>';
  let mod;
  try {
    mod = (await rpc('my_friends'))?.mod;
  } catch (err) {
    return state(err?.message === 'aal2' ? need2fa : esc(explainChat(err)));
  }
  if (!mod?.moderator) return state('Esta página es solo para moderación. <a href="./">Volver a CLICK!</a>');
  if (mod.needs_2fa) return state(need2fa);
  try {
    queue = await rpc('mod_queue') ?? [];
  } catch (err) {
    return state(esc(explainChat(err)));
  }
  render();
  showTeam();
  showErrors();
}

start();
