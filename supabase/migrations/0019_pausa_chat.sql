-- Pausa automática del chat: si 3 personas distintas denuncian a alguien en 24 horas, no puede
-- enviar mensajes ni recomendar juegos hasta que moderación revise sus denuncias pendientes.
-- Le siguen pudiendo escribir (para que nadie se quede sin poder contestar si la denuncia era injusta).

alter table public.profiles add column if not exists chat_hold_at timestamptz;

-- Al llegar una denuncia se mira si toca pausar; al revisarse o borrarse, si ya no queda ninguna pendiente.
create or replace function public.reports_hold() returns trigger
language plpgsql security definer set search_path = '' as
$$
declare t uuid := case when tg_op = 'DELETE' then old.target else new.target end;
begin
  if tg_op = 'INSERT' then
    update public.profiles p set chat_hold_at = now()
      where p.id = t and p.chat_hold_at is null
        and (select count(distinct r.reporter) from public.reports r
             where r.target = t and r.status = 'pending' and r.created_at > now() - interval '24 hours') >= 3;
  else
    update public.profiles p set chat_hold_at = null
      where p.id = t and p.chat_hold_at is not null
        and not exists (select 1 from public.reports r where r.target = t and r.status = 'pending');
  end if;
  return null;
end
$$;
revoke all on function public.reports_hold() from public, anon, authenticated;
drop trigger if exists reports_hold on public.reports;
create trigger reports_hold after insert or update of status or delete on public.reports
  for each row execute function public.reports_hold();

-- Los mensajes solo se crean desde send_message y recommend_game: aquí se paran los dos.
create or replace function public.messages_hold() returns trigger
language plpgsql security definer set search_path = '' as
$$
begin
  if exists (select 1 from public.profiles p where p.id = new.from_id and p.chat_hold_at is not null) then
    raise exception 'en_revision';
  end if;
  return new;
end
$$;
revoke all on function public.messages_hold() from public, anon, authenticated;
drop trigger if exists messages_hold on public.messages;
create trigger messages_hold before insert on public.messages
  for each row execute function public.messages_hold();

-- La cola de moderación dice si el chat de esa persona está en pausa
create or replace function public.mod_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as
$$
begin
  if auth.uid() is null then raise exception 'sin_sesion'; end if;
  if not public.is_moderator() then raise exception 'no_moderador'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'kind', r.kind, 'reason', r.reason, 'note', r.note, 'snapshot', r.snapshot, 'created_at', r.created_at,
      'target', jsonb_build_object('id', p.id, 'name', p.display_name, 'code', p.friend_code, 'avatar', p.avatar,
                                   'suspended_until', case when p.suspended_until > now() then p.suspended_until end,
                                   'chat_held', p.chat_hold_at is not null),
      'history', coalesce((select jsonb_agg(jsonb_build_object('action', l.action, 'reason', l.reason, 'at', l.created_at) order by l.created_at desc)
                           from (select * from public.moderation_log l where l.target = r.target order by l.created_at desc limit 20) l), '[]'::jsonb),
      'others', (select count(*) from public.reports o where o.target = r.target and o.status = 'pending' and o.id <> r.id))
      order by r.created_at, r.id)
    from (select * from public.reports r where r.status = 'pending' order by r.created_at, r.id limit 100) r
    join public.profiles p on p.id = r.target), '[]'::jsonb);
end $$;

-- Igual que en 0009, y además dice si el chat está en pausa (para avisar antes de escribir)
create or replace function public.my_profile() returns jsonb
language plpgsql stable security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); r public.profiles;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  select * into r from public.profiles where id = uid;
  if not found then raise exception 'sin_sesion'; end if;
  return jsonb_build_object(
    'display_name', r.display_name, 'avatar', r.avatar, 'banner', r.banner, 'showcase', to_jsonb(r.showcase),
    'friend_code', r.friend_code, 'coins', r.coins,
    'coins_today', case when r.coins_day = current_date then r.coins_today else 0 end,
    'items', coalesce((select jsonb_agg(u.item_id order by u.item_id) from public.user_items u where u.user_id = uid), '[]'::jsonb),
    'rules_accepted', r.rules_accepted_at is not null,
    'suspended_until', case when r.suspended_until > now() then r.suspended_until end,
    'chat_held', r.chat_hold_at is not null);
end $$;
