-- Fase 4: chat de texto entre amigos, borrar mensajes, normas, suspensiones y tiempo real.
-- Los filtros (enlaces, correos, teléfonos) son los mismos que usa js/chat.js; los casos de
-- tests/chat-cases.json se prueban en los dos sitios.

alter table public.profiles
  add column rules_accepted_at timestamptz,
  add column suspended_until timestamptz;   -- 'infinity' = para siempre

-- Un mensaje borrado se queda sin texto ni juego
do $$
declare c text;
begin
  select conname into c from pg_constraint
  where conrelid = 'public.messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%game_id IS NOT NULL%';
  execute format('alter table public.messages drop constraint %I', c);
end $$;
alter table public.messages add constraint messages_content check (
  deleted_at is not null or (kind = 'game' and game_id is not null) or (kind = 'text' and body is not null));

-- ---------- Ayudantes ----------
-- ¿Es una conversación mía con un amigo sin bloqueo? Solo responde sobre las propias.
create or replace function public.chat_visible(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as
$$
  select (select auth.uid()) in (x, y) and public.are_friends(x, y) and not public.blocked_between(x, y)
$$;
revoke all on function public.chat_visible(uuid, uuid) from public, anon;
grant execute on function public.chat_visible(uuid, uuid) to authenticated;

create or replace function public.is_suspended(u uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce((select p.suspended_until > now() from public.profiles p where p.id = u), false) $$;

-- Espacios juntos en uno y sin espacios a los lados
create or replace function public.clean_text(t text) returns text
language sql immutable set search_path = '' as
$$ select btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g'), ' ') $$;

-- vacio, largo, correo, enlace o telefono (null si se puede mandar)
create or replace function public.chat_problem(t text) returns text
language plpgsql immutable set search_path = '' as
$$
declare
  s text := public.clean_text(t);
  l text := lower(s);
  dots text;
begin
  if s = '' then return 'vacio'; end if;
  if char_length(s) > 500 then return 'largo'; end if;
  if l ~ '[^\s@]+\s*@\s*[^\s@]+\s*\.\s*[a-z]{2,}' then return 'correo'; end if;
  -- «algo . com» y «w w w» cuentan como enlace; «ayer. Es» (punto pegado y espacio detrás) no
  dots := regexp_replace(regexp_replace(l, '\s+\.\s*', '.', 'g'), 'w\s+w\s+w\.', 'www.', 'g');
  if dots ~ ('https?://|www\.|(^|[^a-z0-9À-ɏ_-])[a-z0-9-]+\.(com|es|net|org|gg|io|me|tv|ly|co|xyz|app|link|info|eu|uk|de|fr|it|ru|be|ch|us|cat|gal|eus)($|[^a-z0-9À-ɏ_-])') then
    return 'enlace';
  end if;
  -- 7 cifras o más, aunque vayan separadas por espacios, puntos, guiones o paréntesis
  if regexp_replace(s, '([0-9])[\s.\-–—()+/]+(?=[0-9])', '\1', 'g') ~ '[0-9]{7,}' then return 'telefono'; end if;
  return null;
end $$;

-- Tapa con asteriscos las palabras prohibidas (las de los nombres), solas o con final de plural,
-- femenino o aumentativo. «retrasado» y «retard» se dejan: en juegos se usan para los retrasos.
create or replace function public.mask_words(t text) returns text
language plpgsql stable security definer set search_path = '' as
$$
declare out text := t; tok text; n text;
begin
  for tok in select distinct m[1] from regexp_matches(t, '([A-Za-z0-9À-ɏ@]+)', 'g') m loop
    n := public.norm_name(tok);
    if exists (select 1 from public.banned_words w
               where w.word not in ('retrasado', 'retard')
                 and (n = w.word or (left(n, length(w.word)) = w.word
                      and substr(n, length(w.word) + 1) in ('s', 'es', 'a', 'as', 'o', 'os', 'azo', 'aza', 'azos', 'azas')))) then
      out := regexp_replace(out, '(^|[^A-Za-z0-9À-ɏ@])' || tok || '(?=$|[^A-Za-z0-9À-ɏ@])', '\1' || repeat('*', char_length(tok)), 'g');
    end if;
  end loop;
  return out;
end $$;

revoke all on function public.is_suspended(uuid), public.clean_text(text), public.chat_problem(text), public.mask_words(text)
  from public, anon, authenticated;

-- ---------- Lectura directa (para el tiempo real de Supabase) ----------
grant select on public.messages to authenticated;
create policy "veo mis conversaciones" on public.messages for select to authenticated
  using (public.chat_visible(from_id, to_id));
create policy "segundo paso" on public.messages as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- ---------- Funciones que usa la web ----------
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
    'suspended_until', case when r.suspended_until > now() then r.suspended_until end);
end $$;

-- Igual que en 0007, pero quien está suspendido no se cambia el nombre
create or replace function public.update_profile(p_name text, p_avatar jsonb, p_banner text, p_showcase int[])
returns jsonb language plpgsql volatile security definer set search_path = '' as
$$
declare
  uid uuid := auth.uid();
  n text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
  sc int[] := coalesce(p_showcase, '{}');
  k text; v text;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if public.is_suspended(uid) and n is distinct from (select p.display_name from public.profiles p where p.id = uid) then
    raise exception 'suspendido';
  end if;
  if n is not null then
    if n !~ '^[A-Za-zÀ-ÖØ-öø-ÿ0-9 _-]{3,20}$' then raise exception 'nombre'; end if;
    if not public.name_ok(n) then raise exception 'palabra'; end if;
  end if;
  if p_avatar is null or jsonb_typeof(p_avatar) <> 'object' then raise exception 'pieza'; end if;
  for k, v in select * from jsonb_each_text(p_avatar) loop
    if not exists (select 1 from public.shop_items s where s.id = v and s.kind = 'avatar' and s.slot = k)
       or not public.owns(uid, v) then
      raise exception 'pieza';
    end if;
  end loop;
  if not exists (select 1 from public.shop_items s where s.id = p_banner and s.kind = 'banner')
     or not public.owns(uid, p_banner) then
    raise exception 'banner';
  end if;
  if cardinality(sc) > 3
     or cardinality(sc) <> (select count(distinct x) from unnest(sc) x)
     or cardinality(sc) <> (select count(*) from public.games g where g.id = any(sc)) then
    raise exception 'vitrina';
  end if;
  update public.profiles set display_name = n, avatar = p_avatar, banner = p_banner, showcase = sc where id = uid;
  return public.my_profile();
end $$;

create or replace function public.accept_rules() returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  update public.profiles set rules_accepted_at = coalesce(rules_accepted_at, now()) where id = uid;
end $$;

-- Igual que en 0008, pero quien está suspendido no pide amistad (y no gasta intento)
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
  if public.is_suspended(uid) then return jsonb_build_object('error', 'suspendido'); end if;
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
  if public.is_suspended(uid) then raise exception 'suspendido'; end if;
  if me.display_name is null then raise exception 'sin_nombre'; end if;
  if public.friend_count(uid) >= 200 or public.friend_count(other) >= 200 then raise exception 'muchos_amigos'; end if;
  perform public.make_friends(uid, other);
end $$;

-- Límite común a textos y tarjetas: 20 por minuto y 500 al día
create or replace function public.too_many_messages(u uuid) returns boolean
language sql stable security definer set search_path = '' as
$$
  select (select count(*) from public.messages m where m.from_id = u and m.created_at > now() - interval '1 minute') >= 20
      or (select count(*) from public.messages m where m.from_id = u and m.created_at >= current_date) >= 500
$$;
revoke all on function public.too_many_messages(uuid) from public, anon, authenticated;

-- Cómo se enseña un mensaje a quien lo pide (un borrado, sin texto ni juego)
create or replace function public.message_json(m public.messages, uid uuid) returns jsonb
language sql stable set search_path = '' as
$$
  select case when m.deleted_at is not null
    then jsonb_build_object('id', m.id, 'mine', m.from_id = uid, 'kind', m.kind, 'deleted', true, 'at', m.created_at)
    else jsonb_build_object('id', m.id, 'mine', m.from_id = uid, 'kind', m.kind, 'game_id', m.game_id, 'body', m.body,
                            'deleted', false, 'at', m.created_at) end
$$;
revoke all on function public.message_json(public.messages, uuid) from public, anon, authenticated;

-- Ahora devuelve la tarjeta creada, como send_message (antes no devolvía nada)
drop function public.recommend_game(uuid, bigint);
create function public.recommend_game(p_user uuid, p_game bigint) returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); m public.messages;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if not public.are_friends(uid, p_user) or public.blocked_between(uid, p_user) then raise exception 'no_amigo'; end if;
  if public.is_suspended(uid) then raise exception 'suspendido'; end if;
  if not exists (select 1 from public.games g where g.id = p_game and g.parent_id is null) then raise exception 'juego'; end if;
  if public.too_many_messages(uid) then raise exception 'muchos_mensajes'; end if;
  insert into public.messages (from_id, to_id, kind, game_id) values (uid, p_user, 'game', p_game) returning * into m;
  delete from public.messages x where x.created_at < now() - interval '12 months';
  return public.message_json(m, uid);
end $$;

create or replace function public.send_message(p_to uuid, p_body text) returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); t text := public.clean_text(p_body); problem text; m public.messages;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if not public.are_friends(uid, p_to) or public.blocked_between(uid, p_to) then raise exception 'no_amigo'; end if;
  if public.is_suspended(uid) then raise exception 'suspendido'; end if;
  if not exists (select 1 from public.profiles p where p.id = uid and p.rules_accepted_at is not null) then
    raise exception 'normas';
  end if;
  problem := public.chat_problem(t);
  if problem is not null then raise exception '%', problem; end if;
  if public.too_many_messages(uid) then raise exception 'muchos_mensajes'; end if;
  insert into public.messages (from_id, to_id, kind, body) values (uid, p_to, 'text', public.mask_words(t)) returning * into m;
  delete from public.messages x where x.created_at < now() - interval '12 months';
  return public.message_json(m, uid);
end $$;

create or replace function public.delete_message(p_id bigint) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  update public.messages m set deleted_at = now(), body = null, game_id = null
  where m.id = p_id and m.from_id = uid and m.deleted_at is null;
  if not found then raise exception 'no_existe'; end if;
end $$;

create or replace function public.mark_read(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  update public.messages m set read_at = now() where m.from_id = p_user and m.to_id = uid and m.read_at is null;
end $$;

-- 50 mensajes (lo más nuevo primero); con p_before, los de antes de ese. Marca como leídos los suyos.
drop function public.conversation(uuid);
create function public.conversation(p_user uuid, p_before bigint default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); out jsonb;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  if not public.are_friends(uid, p_user) or public.blocked_between(uid, p_user) then raise exception 'no_amigo'; end if;
  select coalesce(jsonb_agg(public.message_json(m, uid) order by m.id desc), '[]'::jsonb) into out
  from (select * from public.messages m
        where ((m.from_id = uid and m.to_id = p_user) or (m.from_id = p_user and m.to_id = uid))
          and (p_before is null or m.id < p_before)
        order by m.id desc limit 50) m;
  update public.messages m set read_at = now() where m.from_id = p_user and m.to_id = uid and m.read_at is null;
  return out;
end $$;

revoke all on function public.accept_rules(), public.send_message(uuid, text), public.delete_message(bigint),
  public.mark_read(uuid), public.conversation(uuid, bigint), public.recommend_game(uuid, bigint) from public, anon;
grant execute on function public.accept_rules(), public.send_message(uuid, text), public.delete_message(bigint),
  public.mark_read(uuid), public.conversation(uuid, bigint), public.recommend_game(uuid, bigint) to authenticated;
