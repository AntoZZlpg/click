// Monedas. Sin cuenta se guardan en este aparato (click.coins). Con cuenta las cuenta el
// servidor: los toques se mandan en tandas (earn_coins) y la cifra que se ve es la del
// servidor más los toques que aún no ha contado. Nunca se escriben las monedas a mano.
//
// api (ver profile.js): earn(n) → {coins, granted, left} · claim(n) → {coins, claimed} · mine() → {coins}
export function createWallet({ store, every = 4000, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let api = null;
  let server = 0;
  let pending = 0;   // toques que el servidor aún no ha contado
  let timer = 0;
  let wait = every;  // tras un fallo se espera el doble cada vez, hasta un minuto
  let sending = false;
  let session = 0;   // cambia al cerrar sesión: lo que llegue de antes ya no vale
  const subs = new Set();

  const guest = () => Number(store.get('coins', 0)) || 0;
  const value = () => (api ? server + pending : guest());
  const emit = () => { const n = value(); for (const fn of subs) fn(n); };

  function schedule() {
    if (timer || !api || !pending) return;
    timer = setTimer(() => { timer = 0; flush(); }, wait);
  }

  async function flush() {
    if (!api || !pending || sending) return;
    const a = api;
    sending = true;
    try {
      const r = await a.earn(pending);
      if (a !== api) return;
      server = r.coins;
      // Lo que no contó por ir demasiado rápido se manda en la próxima tanda; si ya no
      // quedan monedas por hoy, se olvida.
      pending = r.left === 0 ? 0 : Math.min(Math.max(pending - r.granted, 0), 60);
      wait = every;
      emit();
    } catch (err) {
      if (a === api) wait = Math.min(wait * 2, 60000);
      console.warn('No se pudieron guardar las monedas; se reintentará', err);
    } finally {
      sending = false;
      schedule();
    }
  }

  return {
    value,
    tap() {
      if (api) { pending++; schedule(); } else store.set('coins', guest() + 1);
      emit();
      return value();
    },
    async signIn(a) {
      const mine = guest();
      const s = session;
      const r = mine > 0 ? await a.claim(mine) : await a.mine();
      // Las del invitado que se han pasado a la cuenta dejan de estar en el aparato
      if (r.claimed > 0) store.set('coins', Math.max(guest() - r.claimed, 0));
      if (s !== session) { emit(); return; }
      api = a;
      server = Number(r.coins) || 0;
      pending = 0;
      emit();
    },
    set(coins) { server = Number(coins) || 0; emit(); },
    flush,
    signOut() {
      session++;
      api = null;
      pending = 0;
      wait = every;
      if (timer) clearTimer(timer);
      timer = 0;
      emit();
    },
    onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
