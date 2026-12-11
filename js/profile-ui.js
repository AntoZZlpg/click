// Pestañas Perfil, Avatar y Tienda de «Tu cuenta». Solo se carga al entrar en una cuenta.
import { SLOT_NAMES, PIECES, DEFAULT_AVATAR, DEFAULT_BANNER, normalizeAvatar, avatarSvg, bannerSvg, piece } from './avatar.js';
import { cleanName, nameProblem } from './names.js';
import { PROFILE_ERRORS, explainProfile } from './profile.js';
import { esc } from './cover.js';

const $ = id => document.getElementById(id);
const EDIT_ORDER = ['face', 'skin', 'eyes', 'mouth', 'hair', 'hairColor', 'extra', 'bg'];
const LOCK = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="8" rx="2" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const isGame = id => /^\d+$/.test(String(id));
const coinsText = n => `${n} ${n === 1 ? 'moneda' : 'monedas'}`;

/**
 * api: profileApi() · wallet: wallet.js · tabs: { select(name, focus), onShow(fn) } (de account-ui)
 * onAvatar(svg | null): dibuja el avatar en el botón de arriba
 */
export function initProfile({ api, wallet, catalog, store, sound, tabs, onAvatar }) {
  let prof = null;                    // lo último que ha dicho el servidor
  let draft = { ...DEFAULT_AVATAR };  // avatar que se está editando (sin guardar)
  let banner = DEFAULT_BANNER;        // fondo elegido en Perfil (sin guardar)
  let show = [];                      // juegos elegidos para enseñar
  let slot = 'face';
  let kind = 'avatar';
  let trying = null;                  // pieza que se está probando en la tienda
  let asking = null;                  // pieza con la confirmación de compra abierta
  let games = [];                     // juegos que se pueden enseñar: [{ id, title }]

  const owned = id => piece(id)?.price === 0 || !!prof?.items?.includes(id);
  const say = (pan, text = '', error = false) => {
    const el = $(pan).querySelector(':scope > [role="status"]');
    el.textContent = text;
    el.classList.toggle('is-error', error);
  };
  const busy = (el, on) => { el.disabled = on; el.setAttribute('aria-busy', String(on)); };

  // ---------- Perfil ----------
  function renderProfile() {
    $('profBanner').innerHTML = bannerSvg(banner);
    $('profFace').innerHTML = avatarSvg(prof.avatar, { size: 96 });
    $('profShown').textContent = prof.display_name || 'Sin nombre todavía';
    $('profCode').textContent = prof.friend_code;
    const mine = PIECES.filter(p => p.kind === 'banner' && owned(p.id));
    $('profBanners').innerHTML = mine.map(p => `<button class="prof__bn" type="button" data-banner="${p.id}" aria-pressed="${p.id === banner}" aria-label="${esc(p.name)}">${bannerSvg(p.id)}</button>`).join('')
      + '<button class="prof__bn prof__bn--more" type="button" data-more>Más fondos en la tienda</button>';
    renderShowcase();
  }

  function renderShowcase() {
    const has = games.length > 0;
    $('profShowNote').hidden = has;
    $('profShow').innerHTML = has ? [0, 1, 2].map(i => `<select aria-label="Juego ${i + 1}" data-show="${i}"><option value="">Ninguno</option>${games.map(g => `<option value="${g.id}"${String(show[i] ?? '') === g.id ? ' selected' : ''}>${esc(g.title)}</option>`).join('')}</select>`).join('') : '';
  }

  async function loadGames() {
    const ids = [...new Set([...store.list('fav'), ...store.list('own'), ...store.list('done'), ...show.map(String)])].filter(isGame).slice(0, 80);
    try {
      const list = await catalog.many(ids);
      games = list.map(g => ({ id: String(g.id), title: g.title })).sort((a, b) => a.title.localeCompare(b.title, 'es'));
    } catch (err) {
      console.warn('No se pudieron traer los títulos de tus juegos', err);
      games = [];
    }
    if (prof) renderShowcase();
  }

  $('profName').addEventListener('input', () => {
    const v = $('profName').value;
    $('profName').removeAttribute('aria-invalid');
    if (cleanName(v).length >= 3 && nameProblem(v)) $('profName').setAttribute('aria-invalid', 'true');
  });
  $('profBanners').addEventListener('click', e => {
    if (e.target.closest('[data-more]')) { kind = 'banner'; tabs.select('Tienda'); return; }
    const b = e.target.closest('[data-banner]');
    if (!b) return;
    banner = b.dataset.banner;
    sound.play('tick');
    renderProfile();
  });
  $('profShow').addEventListener('change', e => {
    const i = Number(e.target.dataset.show);
    show[i] = e.target.value || null;
  });
  $('profCopy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prof.friend_code);
      $('profCopy').textContent = 'Copiado';
      setTimeout(() => { $('profCopy').textContent = 'Copiar'; }, 1600);
    } catch {
      say('panPerfil', 'No se pudo copiar. Selecciona el código y cópialo a mano.', true);
    }
  });
  $('profSave').addEventListener('click', async () => {
    const name = cleanName($('profName').value);
    const problem = name ? nameProblem(name) : null;
    if (problem) {
      $('profName').setAttribute('aria-invalid', 'true');
      say('panPerfil', PROFILE_ERRORS[problem], true);
      $('profName').focus();
      return;
    }
    const picked = [...new Set(show.filter(Boolean))].map(Number);
    busy($('profSave'), true);
    say('panPerfil', 'Guardando…');
    try {
      prof = await api.save({ name: name || null, avatar: normalizeAvatar(prof.avatar), banner, showcase: picked });
      show = [...prof.showcase];
      $('profName').value = prof.display_name ?? '';
      $('profName').removeAttribute('aria-invalid');
      renderProfile();
      say('panPerfil', 'Guardado.');
      sound.play('pop');
    } catch (err) {
      say('panPerfil', explainProfile(err), true);
      if (err?.message === 'nombre' || err?.message === 'palabra') $('profName').setAttribute('aria-invalid', 'true');
    } finally {
      busy($('profSave'), false);
    }
  });

  // ---------- Avatar ----------
  function renderAvatar() {
    $('avPreview').innerHTML = avatarSvg(draft, { size: 148, title: 'Así queda tu avatar' });
    $('avSlots').innerHTML = EDIT_ORDER.map(s => `<button class="chip" type="button" data-slot="${s}" aria-pressed="${s === slot}">${SLOT_NAMES[s]}</button>`).join('');
    const list = PIECES.filter(p => p.slot === slot).sort((a, b) => (a.price > 0) - (b.price > 0) || a.price - b.price);
    $('avGrid').innerHTML = list.map(p => {
      const locked = !owned(p.id);
      return `<button class="av__piece${locked ? ' is-locked' : ''}" type="button" data-piece="${p.id}" aria-pressed="${draft[slot] === p.id}" aria-label="${esc(p.name)}${locked ? `, en la tienda por ${coinsText(p.price)}` : ''}">`
        + avatarSvg({ ...draft, [slot]: p.id }, { size: 64 })
        + (locked ? `<span class="av__lock">${LOCK}${p.price}</span>` : '')
        + '</button>';
    }).join('');
  }

  $('avSlots').addEventListener('click', e => {
    const b = e.target.closest('[data-slot]');
    if (!b) return;
    slot = b.dataset.slot;
    sound.play('tick');
    renderAvatar();
  });
  $('avGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-piece]');
    if (!b) return;
    const id = b.dataset.piece;
    if (!owned(id)) {
      // De pago y sin comprar: a la tienda, con la pieza puesta para verla
      kind = 'avatar'; trying = id; asking = null;
      tabs.select('Tienda');
      document.querySelector(`#shopList [data-item="${id}"] [data-buy]`)?.focus();
      return;
    }
    draft = { ...draft, [slot]: id };
    sound.play('tick');
    renderAvatar();
  });
  $('avSave').addEventListener('click', async () => {
    busy($('avSave'), true);
    say('panAvatar', 'Guardando…');
    try {
      prof = await api.save({ name: prof.display_name, avatar: draft, banner: prof.banner, showcase: prof.showcase });
      draft = normalizeAvatar(prof.avatar);
      onAvatar(avatarSvg(prof.avatar, { size: 48 }));
      renderProfile();
      renderAvatar();
      say('panAvatar', 'Guardado. Ya llevas tu avatar nuevo.');
      sound.play('pop');
    } catch (err) {
      say('panAvatar', explainProfile(err), true);
    } finally {
      busy($('avSave'), false);
    }
  });

  // ---------- Tienda ----------
  function renderShop() {
    $('shopCoins').textContent = String(wallet.value());
    for (const b of $('shopKinds').querySelectorAll('[data-kind]')) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    const t = trying && piece(trying)?.kind === kind ? piece(trying) : null;
    $('shopPreview').innerHTML = kind === 'avatar'
      ? avatarSvg(t ? { ...draft, [t.slot]: t.id } : draft, { size: 120, title: t ? `Probando: ${t.name}` : 'Tu avatar' })
      : `<div class="shop__bn">${bannerSvg(t ? t.id : banner)}</div>`;
    const list = PIECES.filter(p => p.kind === kind && p.price > 0 && !owned(p.id)).sort((a, b) => a.price - b.price || a.name.localeCompare(b.name, 'es'));
    if (!list.length) {
      $('shopList').innerHTML = `<li class="shop__empty">${kind === 'avatar' ? 'Ya tienes todas las piezas.' : 'Ya tienes todos los fondos.'}</li>`;
      return;
    }
    const have = wallet.value();
    $('shopList').innerHTML = list.map(p => {
      const pic = kind === 'avatar' ? avatarSvg({ ...draft, [p.slot]: p.id }, { size: 56 }) : `<span class="shop__mini">${bannerSvg(p.id)}</span>`;
      const what = kind === 'avatar' ? SLOT_NAMES[p.slot] : 'Fondo del perfil';
      const actions = asking === p.id
        ? `<div class="shop__act"><p class="shop__ask">¿Seguro? Te quedarán ${coinsText(have - p.price)}.</p><button class="btn btn--sm" type="button" data-yes>Sí, comprar</button><button class="btn btn--quiet btn--sm" type="button" data-no>No</button></div>`
        : `<div class="shop__act"><button class="btn btn--quiet btn--sm" type="button" data-try aria-pressed="${trying === p.id}">Probar</button><button class="btn btn--sm" type="button" data-buy>Comprar por ${p.price}</button></div>`;
      return `<li class="shop__item${trying === p.id ? ' is-trying' : ''}${asking === p.id ? ' is-asking' : ''}" data-item="${p.id}">${pic}<div class="shop__info"><b>${esc(p.name)}</b><span>${what} · ${coinsText(p.price)}</span></div>${actions}</li>`;
    }).join('');
  }

  $('shopKinds').addEventListener('click', e => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    kind = b.dataset.kind; asking = null;
    sound.play('tick');
    renderShop();
  });
  $('shopList').addEventListener('click', async e => {
    const li = e.target.closest('[data-item]');
    if (!li) return;
    const p = piece(li.dataset.item);
    if (e.target.closest('[data-try]')) {
      trying = trying === p.id ? null : p.id;
      sound.play('tick');
      renderShop();
    } else if (e.target.closest('[data-buy]')) {
      const short = p.price - wallet.value();
      if (short > 0) {
        say('panTienda', `Te faltan ${coinsText(short)}. Toca los iconos del fondo para ganar más.`, true);
        return;
      }
      asking = p.id; trying = p.id;
      say('panTienda');
      renderShop();
      $('shopList').querySelector(`[data-item="${p.id}"] [data-yes]`)?.focus();
    } else if (e.target.closest('[data-no]')) {
      asking = null;
      renderShop();
      $('shopList').querySelector(`[data-item="${p.id}"] [data-buy]`)?.focus();
    } else if (e.target.closest('[data-yes]')) {
      busy(e.target.closest('[data-yes]'), true);
      say('panTienda', 'Comprando…');
      try {
        await wallet.flush(); // que el servidor cuente antes los toques pendientes
        const r = await api.buy(p.id);
        wallet.set(r.coins);
        prof.items = r.items;
        if (p.kind === 'avatar') draft = { ...draft, [p.slot]: p.id }; else banner = p.id;
        asking = null; trying = null;
        renderShop();
        renderProfile();
        say('panTienda', `¡${p.name} ya es tuyo! ${p.kind === 'avatar' ? 'Guarda el avatar para llevarlo puesto.' : 'Guarda el perfil para ponértelo.'}`);
        sound.play('fanfare');
      } catch (err) {
        asking = null;
        renderShop();
        say('panTienda', explainProfile(err), true);
      }
    }
  });
  wallet.onChange(n => { if (!$('panTienda').hidden) $('shopCoins').textContent = String(n); });

  tabs.onShow(name => {
    if (!prof) return;
    if (name === 'Avatar') renderAvatar();
    if (name === 'Tienda') renderShop();
  });

  return {
    async load() {
      say('panPerfil', 'Cargando tu perfil…');
      try {
        prof = await api.mine();
      } catch (err) {
        console.warn('No se pudo traer el perfil', err);
        say('panPerfil', `No se pudo cargar tu perfil. ${explainProfile(err)}`, true);
        return;
      }
      draft = normalizeAvatar(prof.avatar);
      banner = prof.banner;
      show = [...prof.showcase];
      $('profName').value = prof.display_name ?? '';
      renderProfile();
      say('panPerfil');
      onAvatar(avatarSvg(prof.avatar, { size: 48 }));
      loadGames();
    },
    reset() {
      prof = null; draft = { ...DEFAULT_AVATAR }; banner = DEFAULT_BANNER; show = []; games = [];
      slot = 'face'; kind = 'avatar'; trying = null; asking = null;
      $('profName').value = '';
      for (const pan of ['panPerfil', 'panAvatar', 'panTienda']) say(pan);
    },
  };
}
