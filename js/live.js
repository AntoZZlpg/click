// Mensajes nuevos al momento con Supabase Realtime. La base de datos solo envía las filas
// que el usuario puede leer (la política «veo mis conversaciones» de 0009).
export function realtimeLive(client, uid) {
  let ch = null;
  return {
    start({ onInsert, onUpdate }) {
      if (ch) return;
      const filter = `to_id=eq.${uid}`;
      const mine = `from_id=eq.${uid}`; // mis mensajes, cuando el otro los lee («Visto»)
      ch = client.channel(`chat-${uid}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, p => onInsert?.(p.new))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter }, p => onUpdate?.(p.new))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: mine }, p => onUpdate?.(p.new))
        .subscribe();
    },
    stop() {
      if (!ch) return;
      client.removeChannel(ch);
      ch = null;
    },
  };
}
