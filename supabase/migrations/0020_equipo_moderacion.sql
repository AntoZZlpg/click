-- Equipo de moderación: quien modera (con el segundo paso) añade a otra persona por su código de amigo
-- o la quita, desde la página de moderación. Nadie se quita a sí mismo (así nunca se queda sin nadie)
-- y como mucho moderan 10. Quien entra al equipo no puede moderar hasta activar el segundo paso.

create or replace function public.mod_list() returns jsonb
language plpgsql stable security definer set search_path = '' as
$$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.is_moderator() then raise exception 'no_moderador'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.user_id, 'name', p.display_name, 'code', p.friend_code, 'avatar', p.avatar, 'me', m.user_id = uid,
      'two_step', exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status::text = 'verified'))
      order by m.user_id <> uid, p.display_name nulls last, p.friend_code)
    from public.moderators m join public.profiles p on p.id = m.user_id), '[]'::jsonb);
end $$;

create or replace function public.mod_add(p_code text) returns void
language plpgsql volatile security definer set search_path = '' as
$$
declare
  raw text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  other uuid;
begin
  if auth.uid() is null then raise exception 'sin_sesion'; end if;
  if not public.is_moderator() then raise exception 'no_moderador'; end if;
  if raw ~ '^(CK)?[0-9]{8}$' then
    select p.id into other from public.profiles p where p.friend_code = 'CK-' || right(raw, 8);
  end if;
  if other is null then raise exception 'codigo'; end if;
  if exists (select 1 from public.moderators m where m.user_id = other) then raise exception 'ya_moderador'; end if;
  -- Un candado para que dos altas a la vez no pasen de 10
  perform pg_advisory_xact_lock(hashtext('moderators'));
  if (select count(*) from public.moderators) >= 10 then raise exception 'muchos_moderadores'; end if;
  insert into public.moderators (user_id) values (other);
end $$;

create or replace function public.mod_remove(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as
$$
begin
  if auth.uid() is null then raise exception 'sin_sesion'; end if;
  if not public.is_moderator() then raise exception 'no_moderador'; end if;
  if p_user = auth.uid() then raise exception 'eres_tu'; end if;
  delete from public.moderators m where m.user_id = p_user;
  if not found then raise exception 'no_existe'; end if;
end $$;

revoke all on function public.mod_list(), public.mod_add(text), public.mod_remove(uuid) from public, anon;
grant execute on function public.mod_list(), public.mod_add(text), public.mod_remove(uuid) to authenticated;
