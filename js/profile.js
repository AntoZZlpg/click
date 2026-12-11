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
    earn: n => call('earn_coins', { p_taps: n }),
    claim: n => call('claim_guest_coins', { p_n: n }),
  };
}
