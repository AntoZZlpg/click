// Amigos en Supabase. Todo pasa por funciones del servidor (supabase/migrations/0008):
// la web no lee las tablas de amistades, bloqueos ni mensajes directamente.
import { explainProfile } from './profile.js';

export function friendsApi(client) {
  const call = async (fn, args) => {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw error;
    return data;
  };
  return {
    list: () => call('my_friends'),
    // Esta función contesta los fallos en vez de lanzarlos (así cuenta cada intento)
    async add(code) {
      const r = await call('send_friend_request', { p_code: code });
      if (r?.error) throw new Error(r.error);
      return r;
    },
    answer: (id, accept) => call('answer_friend_request', { p_id: id, p_accept: accept }),
    cancel: id => call('cancel_friend_request', { p_id: id }),
    remove: user => call('remove_friend', { p_user: user }),
    block: user => call('block_user', { p_user: user }),
    unblock: user => call('unblock_user', { p_user: user }),
    profile: user => call('friend_profile', { p_user: user }),
    recommend: (user, game) => call('recommend_game', { p_user: user, p_game: Number(game) }),
    conversation: user => call('conversation', { p_user: user }),
  };
}

/** «ck 1234 5678», «CK12345678» o «12345678» → «CK-12345678»; si no es un código, null. */
export function cleanCode(s) {
  const raw = String(s ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();
  const m = raw.match(/^(?:CK)?(\d{8})$/);
  return m ? `CK-${m[1]}` : null;
}

/** Los juegos que tenéis los dos, solo él y solo tú (ids como texto, sin repetir). */
export function compareLists(mine, theirs) {
  const me = [...new Set(mine.map(String))];
  const them = [...new Set(theirs.map(String))];
  const mySet = new Set(me);
  const theirSet = new Set(them);
  return {
    both: them.filter(id => mySet.has(id)),
    onlyThem: them.filter(id => !mySet.has(id)),
    onlyMe: me.filter(id => !theirSet.has(id)),
  };
}

export const nameOf = p => p?.name || 'Jugador';

export const FRIEND_ERRORS = {
  codigo: 'No hay nadie con ese código. Revisa que esté bien escrito: CK- y 8 cifras.',
  eres_tu: 'Ese es tu propio código. Pídele el suyo a tu amigo.',
  intentos: 'Has probado muchos códigos seguidos. Espera una hora y vuelve a probar.',
  ya_amigos: 'Ya sois amigos.',
  ya_enviada: 'Ya le has enviado una solicitud. Espera a que la acepte.',
  muchas_pendientes: 'Tienes 20 solicitudes sin contestar. Cancela alguna o espera a que respondan.',
  muchos_amigos: 'Se ha llegado al máximo de 200 amigos.',
  sin_nombre: 'Ponte un nombre en «Perfil» antes de añadir amigos, para que sepan quién eres.',
  bloqueado: 'Tienes bloqueada a esa persona. Desbloquéala primero en «Bloqueados».',
  no_amigo: 'Ya no sois amigos.',
  no_existe: 'Eso ya no está. La lista se ha actualizado.',
  juego: 'Ese juego no está en el catálogo.',
  muchos_mensajes: 'Has enviado muchas recomendaciones seguidas. Espera un poco.',
};
export const explainFriend = err => FRIEND_ERRORS[err?.message] ?? explainProfile(err);
