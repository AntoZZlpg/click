-- Fase 3: amigos por código, bloqueos y recomendaciones de juegos (tarjetas, sin texto).
-- Las tablas no tienen permisos para la web: todo pasa por funciones del servidor que
-- comprueban la amistad, los bloqueos, los límites y el segundo paso (mfa_ok).

create table public.friend_requests (
  id bigint generated always as identity primary key,
  from_id uuid not null references auth.users on delete cascade,
  to_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  unique (from_id, to_id),
  check (from_id <> to_id)
);
create index friend_requests_to on public.friend_requests (to_id);

create table public.friendships (
  a uuid not null references auth.users on delete cascade,
  b uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index friendships_b on public.friendships (b);

create table public.blocks (
  blocker uuid not null references auth.users on delete cascade,
  blocked uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);
create index blocks_blocked on public.blocks (blocked);

-- Cada intento de código cuenta (también los fallidos), para que no se prueben al azar
create table public.friend_code_tries (
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null default now()
);
create index friend_code_tries_user on public.friend_code_tries (user_id, at);

-- Mensajes entre amigos. En esta fase solo tarjetas de juego (kind = 'game'); el texto llega en la fase 4.
create table public.messages (
  id bigint generated always as identity primary key,
  from_id uuid not null references auth.users on delete cascade,
  to_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('text', 'game')),
  body text check (char_length(body) <= 500),
  game_id bigint references public.games on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  deleted_at timestamptz,
  check ((kind = 'game' and game_id is not null) or (kind = 'text' and body is not null))
);
create index messages_pair on public.messages (to_id, from_id, id);
create index messages_from on public.messages (from_id, created_at);
create index messages_age on public.messages (created_at);

alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.friend_code_tries enable row level security;
alter table public.messages enable row level security;
revoke all on public.friend_requests, public.friendships, public.blocks, public.friend_code_tries, public.messages from anon, authenticated;
grant all on public.friend_requests, public.friendships, public.blocks, public.friend_code_tries, public.messages to service_role;

-- ---------- Ayudantes (solo para las funciones de abajo) ----------
create or replace function public.are_friends(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.friendships f where f.a = least(x, y) and f.b = greatest(x, y)) $$;

create or replace function public.blocked_between(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.blocks k where (k.blocker = x and k.blocked = y) or (k.blocker = y and k.blocked = x)) $$;

create or replace function public.friend_count(u uuid) returns integer
language sql stable security definer set search_path = '' as
$$ select count(*)::int from public.friendships f where f.a = u or f.b = u $$;

-- Lo que se enseña de otra persona en listas (nunca el correo ni las monedas)
create or replace function public.person(u uuid) returns jsonb
language sql stable security definer set search_path = '' as
$$ select jsonb_build_object('id', p.id, 'name', p.display_name, 'avatar', p.avatar, 'code', p.friend_code)
   from public.profiles p where p.id = u $$;

-- Hacerse amigos: una fila (a < b) y fuera las solicitudes en los dos sentidos
create or replace function public.make_friends(x uuid, y uuid) returns void
language sql volatile security definer set search_path = '' as
$$
  insert into public.friendships (a, b) values (least(x, y), greatest(x, y)) on conflict do nothing;
  delete from public.friend_requests r where (r.from_id = x and r.to_id = y) or (r.from_id = y and r.to_id = x);
$$;

revoke all on function public.are_friends(uuid, uuid), public.blocked_between(uuid, uuid), public.friend_count(uuid),
  public.person(uuid), public.make_friends(uuid, uuid) from public, anon, authenticated;

-- ---------- Lo que usa la web ----------
create or replace function public.my_friends() returns jsonb
language plpgsql stable security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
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
      from public.blocks k join public.profiles p on p.id = k.blocked where k.blocker = uid), '[]'::jsonb));
end $$;

-- Pedir amistad con un código. No lanza errores (salvo sin sesión o sin segundo paso):
-- si lo hiciera, se desharía también el intento apuntado y se podrían probar códigos sin límite.
create or replace function public.send_friend_request(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare
  uid uuid := auth.uid();
  me public.profiles;
  raw text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  other uuid;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  select * into me from public.profiles where id = uid for update;
  insert into public.friend_code_tries (user_id) values (uid);
  if (select count(*) from public.friend_code_tries t where t.user_id = uid and t.at > now() - interval '1 hour') > 10 then
    return jsonb_build_object('error', 'intentos');
  end if;
  if me.display_name is null then return jsonb_build_object('error', 'sin_nombre'); end if;
  if raw ~ '^(CK)?[0-9]{8}$' then
    select p.id into other from public.profiles p where p.friend_code = 'CK-' || right(raw, 8);
  end if;
  if other is null then return jsonb_build_object('error', 'codigo'); end if;
  if other = uid then return jsonb_build_object('error', 'eres_tu'); end if;
  -- Si te ha bloqueado, se contesta igual que a un código que no existe
  if exists (select 1 from public.blocks k where k.blocker = other and k.blocked = uid) then
    return jsonb_build_object('error', 'codigo');
  end if;
  if exists (select 1 from public.blocks k where k.blocker = uid and k.blocked = other) then
    return jsonb_build_object('error', 'bloqueado');
  end if;
  if public.are_friends(uid, other) then return jsonb_build_object('error', 'ya_amigos'); end if;
  if exists (select 1 from public.friend_requests r where r.from_id = other and r.to_id = uid) then
    if public.friend_count(uid) >= 200 or public.friend_count(other) >= 200 then
      return jsonb_build_object('error', 'muchos_amigos');
    end if;
    perform public.make_friends(uid, other);
    return jsonb_build_object('status', 'friends', 'friend', other);
  end if;
  if exists (select 1 from public.friend_requests r where r.from_id = uid and r.to_id = other) then
    return jsonb_build_object('error', 'ya_enviada');
  end if;
  if (select count(*) from public.friend_requests r where r.from_id = uid) >= 20 then
    return jsonb_build_object('error', 'muchas_pendientes');
  end if;
  if public.friend_count(uid) >= 200 then return jsonb_build_object('error', 'muchos_amigos'); end if;
  insert into public.friend_requests (from_id, to_id) values (uid, other);
  return jsonb_build_object('status', 'sent');
end $$;

create or replace function public.answer_friend_request(p_id bigint, p_accept boolean) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); me public.profiles; other uuid;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  select * into me from public.profiles where id = uid for update;
  select r.from_id into other from public.friend_requests r where r.id = p_id and r.to_id = uid;
  if other is null then raise exception 'no_existe'; end if;
  if not coalesce(p_accept, false) then
    delete from public.friend_requests r where r.id = p_id;
    return;
  end if;
  if me.display_name is null then raise exception 'sin_nombre'; end if;
  if public.friend_count(uid) >= 200 or public.friend_count(other) >= 200 then raise exception 'muchos_amigos'; end if;
  perform public.make_friends(uid, other);
end $$;

create or replace function public.cancel_friend_request(p_id bigint) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  delete from public.friend_requests r where r.id = p_id and r.from_id = uid;
  if not found then raise exception 'no_existe'; end if;
end $$;

create or replace function public.remove_friend(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  delete from public.friendships f where f.a = least(uid, p_user) and f.b = greatest(uid, p_user);
end $$;

-- Bloquear quita la amistad y las solicitudes, y corta perfil, listas y recomendaciones
create or replace function public.block_user(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if p_user = uid then raise exception 'eres_tu'; end if;
  if not exists (select 1 from public.profiles p where p.id = p_user) then raise exception 'no_existe'; end if;
  insert into public.blocks (blocker, blocked) values (uid, p_user) on conflict do nothing;
  delete from public.friendships f where f.a = least(uid, p_user) and f.b = greatest(uid, p_user);
  delete from public.friend_requests r where (r.from_id = uid and r.to_id = p_user) or (r.from_id = p_user and r.to_id = uid);
end $$;

create or replace function public.unblock_user(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  delete from public.blocks k where k.blocker = uid and k.blocked = p_user;
end $$;

-- Perfil y listas de un amigo: solo si sois amigos y no hay bloqueo
create or replace function public.friend_profile(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); r public.profiles;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if not public.are_friends(uid, p_user) or public.blocked_between(uid, p_user) then raise exception 'no_amigo'; end if;
  select * into r from public.profiles where id = p_user;
  return jsonb_build_object(
    'id', r.id, 'name', r.display_name, 'avatar', r.avatar, 'banner', r.banner,
    'showcase', to_jsonb(r.showcase), 'code', r.friend_code,
    'lists', jsonb_build_object(
      'fav', coalesce((select jsonb_agg(g.game_id order by g.updated_at desc, g.game_id) from
        (select * from public.user_games u where u.user_id = p_user and u.fav order by u.updated_at desc limit 500) g), '[]'::jsonb),
      'own', coalesce((select jsonb_agg(g.game_id order by g.updated_at desc, g.game_id) from
        (select * from public.user_games u where u.user_id = p_user and u.own order by u.updated_at desc limit 500) g), '[]'::jsonb),
      'done', coalesce((select jsonb_agg(g.game_id order by g.updated_at desc, g.game_id) from
        (select * from public.user_games u where u.user_id = p_user and u.done order by u.updated_at desc limit 500) g), '[]'::jsonb)));
end $$;

-- Recomendar un juego del catálogo a un amigo (como mucho 20 por minuto y 500 al día)
create or replace function public.recommend_game(p_user uuid, p_game bigint) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if not public.are_friends(uid, p_user) or public.blocked_between(uid, p_user) then raise exception 'no_amigo'; end if;
  if not exists (select 1 from public.games g where g.id = p_game and g.parent_id is null) then raise exception 'juego'; end if;
  if (select count(*) from public.messages m where m.from_id = uid and m.created_at > now() - interval '1 minute') >= 20
     or (select count(*) from public.messages m where m.from_id = uid and m.created_at >= current_date) >= 500 then
    raise exception 'muchos_mensajes';
  end if;
  insert into public.messages (from_id, to_id, kind, game_id) values (uid, p_user, 'game', p_game);
  -- Los mensajes se guardan 12 meses
  delete from public.messages m where m.created_at < now() - interval '12 months';
end $$;

-- Las últimas 100 tarjetas entre los dos (lo más nuevo primero). Marca como leídas las suyas.
create or replace function public.conversation(p_user uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); out jsonb;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if not public.are_friends(uid, p_user) or public.blocked_between(uid, p_user) then raise exception 'no_amigo'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.from_id = uid, 'kind', m.kind, 'game_id', m.game_id,
           'body', m.body, 'at', m.created_at) order by m.id desc), '[]'::jsonb) into out
  from (select * from public.messages m
        where ((m.from_id = uid and m.to_id = p_user) or (m.from_id = p_user and m.to_id = uid)) and m.deleted_at is null
        order by m.id desc limit 100) m;
  update public.messages m set read_at = now() where m.from_id = p_user and m.to_id = uid and m.read_at is null;
  return out;
end $$;

revoke all on function public.my_friends(), public.send_friend_request(text), public.answer_friend_request(bigint, boolean),
  public.cancel_friend_request(bigint), public.remove_friend(uuid), public.block_user(uuid), public.unblock_user(uuid),
  public.friend_profile(uuid), public.recommend_game(uuid, bigint), public.conversation(uuid) from public, anon;
grant execute on function public.my_friends(), public.send_friend_request(text), public.answer_friend_request(bigint, boolean),
  public.cancel_friend_request(bigint), public.remove_friend(uuid), public.block_user(uuid), public.unblock_user(uuid),
  public.friend_profile(uuid), public.recommend_game(uuid, bigint), public.conversation(uuid) to authenticated;
