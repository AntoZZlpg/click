-- «Descargar mis datos»: todo lo que la cuenta guarda de quien la usa, en un solo JSON.
-- De los demás solo va lo que ya ve en la web (nombre y código de amigo). Nunca quién le ha denunciado
-- o bloqueado, ni correos o identificadores de otras personas.

create or replace function public.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  return jsonb_build_object(
    'generated_at', now(),
    'account', (select jsonb_build_object(
        'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at,
        'two_step', exists (select 1 from auth.mfa_factors f where f.user_id = uid and f.status::text = 'verified'),
        'moderator', exists (select 1 from public.moderators m where m.user_id = uid))
      from auth.users u where u.id = uid),
    'profile', (select jsonb_build_object(
        'display_name', p.display_name, 'avatar', p.avatar, 'banner', p.banner, 'showcase', to_jsonb(p.showcase),
        'friend_code', p.friend_code, 'coins', p.coins, 'coins_today', p.coins_today, 'coins_day', p.coins_day,
        'rules_accepted_at', p.rules_accepted_at, 'suspended_until', p.suspended_until, 'created_at', p.created_at)
      from public.profiles p where p.id = uid),
    'lists', coalesce((select jsonb_agg(jsonb_build_object(
        'game_id', g.game_id, 'title', x.title, 'fav', g.fav, 'own', g.own, 'done', g.done, 'wish', g.wish,
        'rating', g.rating, 'updated_at', g.updated_at) order by g.game_id)
      from public.user_games g left join public.games x on x.id = g.game_id where g.user_id = uid), '[]'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('item', i.item_id, 'bought_at', i.bought_at) order by i.bought_at)
      from public.user_items i where i.user_id = uid), '[]'),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('name', p.display_name, 'friend_code', p.friend_code, 'since', f.created_at)
                                          order by f.created_at)
      from public.friendships f join public.profiles p on p.id = case when f.a = uid then f.b else f.a end
      where uid in (f.a, f.b)), '[]'),
    'requests_sent', coalesce((select jsonb_agg(jsonb_build_object('to', p.display_name, 'at', r.created_at) order by r.created_at)
      from public.friend_requests r join public.profiles p on p.id = r.to_id where r.from_id = uid), '[]'),
    'requests_received', coalesce((select jsonb_agg(jsonb_build_object('from', p.display_name, 'at', r.created_at) order by r.created_at)
      from public.friend_requests r join public.profiles p on p.id = r.from_id where r.to_id = uid), '[]'),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('name', p.display_name, 'friend_code', p.friend_code, 'at', b.created_at)
                                          order by b.created_at)
      from public.blocks b join public.profiles p on p.id = b.blocked where b.blocker = uid), '[]'),
    -- Los mensajes que el otro borró no van (se los llevó); los míos borrados, sí
    'messages', coalesce((select jsonb_agg(jsonb_build_object(
        'direction', case when m.from_id = uid then 'enviado' else 'recibido' end,
        'with', p.display_name, 'kind', m.kind, 'body', m.body, 'game_id', m.game_id,
        'at', m.created_at, 'read_at', m.read_at, 'deleted_at', m.deleted_at) order by m.id)
      from public.messages m
      join public.profiles p on p.id = case when m.from_id = uid then m.to_id else m.from_id end
      where m.from_id = uid or (m.to_id = uid and m.deleted_at is null)), '[]'),
    'reports_made', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', r.kind, 'reason', r.reason, 'note', r.note, 'status', r.status, 'at', r.created_at, 'resolved_at', r.resolved_at)
        order by r.created_at)
      from public.reports r where r.reporter = uid), '[]'),
    -- Sobre mí: el motivo y en qué quedó, sin quién denunció ni su nota
    'reports_about_me', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', r.kind, 'reason', r.reason, 'status', r.status, 'action', r.action, 'at', r.created_at) order by r.created_at)
      from public.reports r where r.target = uid), '[]'),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('action', l.action, 'reason', l.reason, 'at', l.created_at)
                                            order by l.created_at)
      from public.moderation_log l where l.target = uid), '[]'),
    'notices', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', n.kind, 'action', n.action, 'reason', n.reason, 'until', n.until, 'at', n.created_at, 'seen_at', n.seen_at)
        order by n.id)
      from public.notices n where n.user_id = uid), '[]'),
    'friend_code_tries', coalesce((select jsonb_agg(t.at order by t.at) from public.friend_code_tries t where t.user_id = uid), '[]'));
end $$;

revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
