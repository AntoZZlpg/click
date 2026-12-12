-- Dos personas que se piden amistad a la vez acaban siendo amigas (antes podían quedar
-- dos solicitudes cruzadas). Igual que en 0009, más un bloqueo por pareja.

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
  if raw ~ '^(CK)?[0-9]{8}$' then
    select p.id into other from public.profiles p where p.friend_code = 'CK-' || right(raw, 8);
  end if;
  -- Una sola petición a la vez por pareja: si los dos se piden amistad a la vez, la segunda
  -- espera a la primera, ve su solicitud y os hace amigos (en vez de dejar dos solicitudes cruzadas)
  if other is not null and other <> uid then
    perform pg_advisory_xact_lock(hashtextextended(least(uid, other)::text || greatest(uid, other)::text, 8));
  end if;
  select * into me from public.profiles where id = uid for update;
  if public.is_suspended(uid) then return jsonb_build_object('error', 'suspendido'); end if;
  insert into public.friend_code_tries (user_id) values (uid);
  if (select count(*) from public.friend_code_tries t where t.user_id = uid and t.at > now() - interval '1 hour') > 10 then
    return jsonb_build_object('error', 'intentos');
  end if;
  if me.display_name is null then return jsonb_build_object('error', 'sin_nombre'); end if;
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
