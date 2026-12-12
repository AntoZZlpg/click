// Perfil, monedas y tienda en Supabase. Todo pasa por funciones del servidor
// (supabase/migrations/0007): la web no puede escribir en el perfil directamente.
export function profileApi(client) {
  const call = async (fn, args) => {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw error;
    return data;
  };
  return {
    mine: () => call('my_profile'),
    save: ({ name, avatar, banner, showcase }) => call('update_profile', { p_name: name, p_avatar: avatar, p_banner: banner, p_showcase: showcase }),
    buy: id => call('buy_item', { p_item: id }),
    earn: n => call('earn_coins', { p_taps: n }),
    claim: n => call('claim_guest_coins', { p_n: n }),
  };
}

// El servidor contesta con un código corto (el mensaje del error); aquí se dice en claro
export const PROFILE_ERRORS = {
  nombre: 'El nombre necesita de 3 a 20 letras o números (también espacios, _ y -).',
  palabra: 'Ese nombre no está permitido. Prueba con otro.',
  pieza: 'Esa pieza no es tuya todavía.',
  banner: 'Ese fondo no es tuyo todavía.',
  vitrina: 'Puedes enseñar hasta 3 juegos del catálogo.',
  sin_monedas: 'Te faltan monedas. Toca los iconos del fondo para ganar más.',
  ya_es_tuyo: 'Ya lo tienes.',
  no_existe: 'Eso ya no está en la tienda.',
  aal2: 'Para esto tienes que haber entrado con el código de la app. Cierra sesión y vuelve a entrar.',
  sin_sesion: 'Tu sesión ha caducado. Vuelve a entrar.',
  suspendido: 'Tu cuenta está suspendida: mientras tanto no puedes cambiar tu nombre.',
};
export const explainProfile = err => PROFILE_ERRORS[err?.message]
  ?? (/fetch|network|load/i.test(err?.message ?? '') ? 'No hay conexión. Prueba de nuevo en un momento.' : 'No se pudo hacer ahora. Prueba de nuevo en un momento.');
