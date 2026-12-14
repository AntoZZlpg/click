-- «Visto»: mis mensajes dicen si el otro ya los ha leído (read_at ya se guardaba al abrir el chat).
-- En los mensajes del otro no se dice nada: solo quien envía sabe si se ha leído lo suyo.
create or replace function public.message_json(m public.messages, uid uuid) returns jsonb
language sql stable set search_path = '' as
$$
  select case when m.deleted_at is not null
    then jsonb_build_object('id', m.id, 'mine', m.from_id = uid, 'kind', m.kind, 'deleted', true, 'at', m.created_at)
    else jsonb_build_object('id', m.id, 'mine', m.from_id = uid, 'kind', m.kind, 'game_id', m.game_id, 'body', m.body,
                            'deleted', false, 'at', m.created_at)
         || case when m.from_id = uid then jsonb_build_object('read', m.read_at is not null) else '{}'::jsonb end end
$$;
revoke all on function public.message_json(public.messages, uuid) from public, anon, authenticated;
