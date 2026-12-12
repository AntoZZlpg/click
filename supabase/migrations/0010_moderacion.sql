-- Fase 4: denuncias, moderación (solo con el segundo paso) y avisos a quien le afecta una decisión.
-- Nadie lee estas tablas directamente: todo pasa por funciones del servidor.

create table public.moderators (
  user_id uuid primary key references auth.users on delete cascade
);

create table public.reports (
  id bigint generated always as identity primary key,
  reporter uuid not null references auth.users on delete cascade,
  target uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('message', 'name')),
  message_id bigint,                      -- sin clave ajena: lo que vale es la copia (snapshot)
  reason text not null check (reason in ('acoso', 'sexual', 'datos', 'spam', 'otro')),
  note text check (char_length(note) <= 200),
  snapshot jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'resolved')),
  action text,
  decision_reason text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users on delete set null,
  unique (reporter, message_id)
);
create unique index reports_one_name on public.reports (reporter, target) where kind = 'name' and status = 'pending';
create index reports_pending on public.reports (created_at) where status = 'pending';
create index reports_reporter on public.reports (reporter, created_at);
create index reports_target on public.reports (target);

create table public.moderation_log (
  id bigint generated always as identity primary key,
  moderator uuid references auth.users on delete set null,
  target uuid not null references auth.users on delete cascade,
  report_id bigint,
  action text not null,
  reason text not null,
  created_at timestamptz not null default now()
);
create index moderation_log_target on public.moderation_log (target, created_at);

create table public.notices (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('decision', 'report_done')),
  action text,
  reason text,
  until timestamptz,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index notices_user on public.notices (user_id, id);

alter table public.moderators enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_log enable row level security;
alter table public.notices enable row level security;
revoke all on public.moderators, public.reports, public.moderation_log, public.notices from anon, authenticated;
grant all on public.moderators, public.reports, public.moderation_log, public.notices to service_role;

-- ---------- Ayudantes ----------
-- Moderar exige estar en la lista y haber entrado con el segundo paso (aal2)
create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = '' as
$$
  select exists (select 1 from public.moderators m where m.user_id = (select auth.uid()))
     and coalesce(auth.jwt()->>'aal', '') = 'aal2'
$$;
revoke all on function public.is_moderator() from public, anon;
grant execute on function public.is_moderator() to authenticated;

-- Cuántas denuncias ha hecho en 24 horas (como mucho 20)
create or replace function public.check_report(uid uuid, p_reason text, p_note text) returns void
language plpgsql stable security definer set search_path = '' as
$$
begin
  if p_reason is null or p_reason not in ('acoso', 'sexual', 'datos', 'spam', 'otro') then raise exception 'motivo'; end if;
  if char_length(coalesce(p_note, '')) > 200 then raise exception 'nota'; end if;
  if (select count(*) from public.reports r where r.reporter = uid and r.created_at > now() - interval '24 hours') >= 20 then
    raise exception 'muchas_denuncias';
  end if;
end $$;
revoke all on function public.check_report(uuid, text, text) from public, anon, authenticated;

-- ---------- Denunciar ----------
create or replace function public.report_message(p_message bigint, p_reason text, p_note text) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); m public.messages;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  select * into m from public.messages x where x.id = p_message and x.to_id = uid and x.deleted_at is null;
  if not found then raise exception 'no_existe'; end if;
  if exists (select 1 from public.reports r where r.reporter = uid and r.message_id = p_message) then raise exception 'ya_denunciado'; end if;
  perform public.check_report(uid, p_reason, p_note);
  insert into public.reports (reporter, target, kind, message_id, reason, note, snapshot)
  values (uid, m.from_id, 'message', m.id, p_reason, nullif(btrim(coalesce(p_note, '')), ''), jsonb_build_object(
    'message', jsonb_build_object('id', m.id, 'from', m.from_id, 'body', m.body, 'kind', m.kind, 'game_id', m.game_id, 'at', m.created_at),
    'context', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'mine_reporter', c.from_id = uid, 'body', c.body, 'kind', c.kind,
                                          'game_id', c.game_id, 'deleted', c.deleted_at is not null, 'at', c.created_at) order by c.id)
      from ((select * from public.messages x
             where ((x.from_id = uid and x.to_id = m.from_id) or (x.from_id = m.from_id and x.to_id = uid)) and x.id < m.id
             order by x.id desc limit 5)
            union all
            (select * from public.messages x
             where ((x.from_id = uid and x.to_id = m.from_id) or (x.from_id = m.from_id and x.to_id = uid)) and x.id > m.id
             order by x.id limit 5)) c), '[]'::jsonb),
    'target', (select jsonb_build_object('name', p.display_name, 'code', p.friend_code) from public.profiles p where p.id = m.from_id)));
end $$;

-- El nombre de un amigo, de quien te pide amistad o de quien has bloqueado
create or replace function public.report_name(p_user uuid, p_reason text, p_note text) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if p_user is null or p_user = uid or not (
       public.are_friends(uid, p_user)
       or exists (select 1 from public.friend_requests r where r.from_id = p_user and r.to_id = uid)
       or exists (select 1 from public.blocks k where k.blocker = uid and k.blocked = p_user)) then
    raise exception 'no_existe';
  end if;
  if exists (select 1 from public.reports r where r.reporter = uid and r.target = p_user and r.kind = 'name' and r.status = 'pending') then
    raise exception 'ya_denunciado';
  end if;
  perform public.check_report(uid, p_reason, p_note);
  insert into public.reports (reporter, target, kind, reason, note, snapshot)
  select uid, p_user, 'name', p_reason, nullif(btrim(coalesce(p_note, '')), ''),
         jsonb_build_object('target', jsonb_build_object('name', p.display_name, 'avatar', p.avatar, 'code', p.friend_code))
  from public.profiles p where p.id = p_user;
end $$;

-- ---------- Moderar ----------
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
                                   'suspended_until', case when p.suspended_until > now() then p.suspended_until end),
      'history', coalesce((select jsonb_agg(jsonb_build_object('action', l.action, 'reason', l.reason, 'at', l.created_at) order by l.created_at desc)
                           from (select * from public.moderation_log l where l.target = r.target order by l.created_at desc limit 20) l), '[]'::jsonb),
      'others', (select count(*) from public.reports o where o.target = r.target and o.status = 'pending' and o.id <> r.id))
      order by r.created_at, r.id)
    from (select * from public.reports r where r.status = 'pending' order by r.created_at, r.id limit 100) r
    join public.profiles p on p.id = r.target), '[]'::jsonb);
end $$;

-- Decide una denuncia. Las demás denuncias pendientes del mismo mensaje (o del mismo nombre) se cierran igual.
create or replace function public.mod_resolve(p_report bigint, p_action text, p_reason text) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); r public.reports; until_ timestamptz;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.is_moderator() then raise exception 'no_moderador'; end if;
  if p_action is null or p_action not in ('descartar', 'borrar', 'renombrar', 'avisar', 'suspender7', 'suspender') then raise exception 'accion'; end if;
  if p_reason is null or p_reason not in ('acoso', 'sexual', 'datos', 'spam', 'otro', 'nombre') then raise exception 'motivo'; end if;
  select * into r from public.reports x where x.id = p_report and x.status = 'pending' for update;
  if not found then raise exception 'no_existe'; end if;
  if p_action = 'borrar' and r.kind <> 'message' then raise exception 'accion'; end if;

  if p_action = 'borrar' then
    update public.messages m set deleted_at = coalesce(m.deleted_at, now()), body = null, game_id = null where m.id = r.message_id;
  elsif p_action = 'renombrar' then
    update public.profiles p set display_name = 'Jugador' where p.id = r.target;
  elsif p_action = 'suspender7' then
    update public.profiles p set suspended_until = case when p.suspended_until = 'infinity' then p.suspended_until else now() + interval '7 days' end
    where p.id = r.target returning p.suspended_until into until_;
  elsif p_action = 'suspender' then
    update public.profiles p set suspended_until = 'infinity' where p.id = r.target returning p.suspended_until into until_;
  end if;

  if p_action <> 'descartar' then
    insert into public.moderation_log (moderator, target, report_id, action, reason) values (uid, r.target, r.id, p_action, p_reason);
    insert into public.notices (user_id, kind, action, reason, until) values (r.target, 'decision', p_action, p_reason, until_);
  end if;

  with done as (
    update public.reports x set status = 'resolved', action = p_action, decision_reason = p_reason, resolved_at = now(), resolved_by = uid
    where x.status = 'pending' and (x.id = r.id
      or (r.kind = 'message' and x.kind = 'message' and x.message_id = r.message_id)
      or (r.kind = 'name' and x.kind = 'name' and x.target = r.target))
    returning x.reporter)
  insert into public.notices (user_id, kind) select distinct d.reporter, 'report_done' from done d;
  -- Lo resuelto se guarda 12 meses
  delete from public.reports x where x.status = 'resolved' and x.resolved_at < now() - interval '12 months';
  delete from public.moderation_log l where l.created_at < now() - interval '12 months';
  delete from public.notices n where n.created_at < now() - interval '12 months';
end $$;

-- Quita una suspensión que está en vigor
create or replace function public.mod_lift(p_user uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.is_moderator() then raise exception 'no_moderador'; end if;
  if p_reason is null or p_reason not in ('revision', 'error') then raise exception 'motivo'; end if;
  update public.profiles p set suspended_until = null where p.id = p_user and p.suspended_until > now();
  if not found then raise exception 'no_existe'; end if;
  insert into public.moderation_log (moderator, target, action, reason) values (uid, p_user, 'levantar', p_reason);
  insert into public.notices (user_id, kind, action, reason) values (p_user, 'decision', 'levantar', p_reason);
end $$;

create or replace function public.seen_notice(p_id bigint) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  update public.notices n set seen_at = now() where n.id = p_id and n.user_id = uid and n.seen_at is null;
  if not found then raise exception 'no_existe'; end if;
end $$;

-- Igual que en 0008, más los avisos sin ver y si eres moderador (y cuántas denuncias esperan)
create or replace function public.my_friends() returns jsonb
language plpgsql stable security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); listed boolean;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  listed := exists (select 1 from public.moderators m where m.user_id = uid);
  return jsonb_build_object(
    'friends', coalesce((
      select jsonb_agg(public.person(o.id) || jsonb_build_object('unread', (
               select count(*) from public.messages m
               where m.from_id = o.id and m.to_id = uid and m.read_at is null and m.deleted_at is null))
             order by lower(coalesce(p.display_name, '')), o.id)
      from (select case when f.a = uid then f.b else f.a end as id from public.friendships f where uid in (f.a, f.b)) o
      join public.profiles p on p.id = o.id), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'user', r.from_id, 'name', p.display_name, 'avatar', p.avatar, 'code', p.friend_code)
             order by r.created_at desc, r.id desc)
      from public.friend_requests r join public.profiles p on p.id = r.from_id where r.to_id = uid), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'code', p.friend_code) order by r.created_at desc, r.id desc)
      from public.friend_requests r join public.profiles p on p.id = r.to_id where r.from_id = uid), '[]'::jsonb),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'avatar', p.avatar) order by k.created_at desc)
      from public.blocks k join public.profiles p on p.id = k.blocked where k.blocker = uid), '[]'::jsonb),
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'action', n.action, 'reason', n.reason, 'until', n.until, 'at', n.created_at)
             order by n.id desc)
      from (select * from public.notices n where n.user_id = uid and n.seen_at is null order by n.id desc limit 20) n), '[]'::jsonb),
    'mod', jsonb_build_object(
      'moderator', listed,
      'needs_2fa', listed and not public.is_moderator(),
      'pending', case when listed and public.is_moderator()
                      then (select count(*) from public.reports r where r.status = 'pending') else 0 end));
end $$;

revoke all on function public.report_message(bigint, text, text), public.report_name(uuid, text, text), public.mod_queue(),
  public.mod_resolve(bigint, text, text), public.mod_lift(uuid, text), public.seen_notice(bigint) from public, anon;
grant execute on function public.report_message(bigint, text, text), public.report_name(uuid, text, text), public.mod_queue(),
  public.mod_resolve(bigint, text, text), public.mod_lift(uuid, text), public.seen_notice(bigint) to authenticated;
