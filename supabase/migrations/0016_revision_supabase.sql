-- Revisión de seguridad y rendimiento (avisos del panel de Supabase).

-- Funciones de disparadores: nadie las llama a mano desde la web.
-- (Un disparador no comprueba este permiso al saltar, así que siguen funcionando.)
revoke execute on function public.handle_new_user() from public, anon, authenticated;
do $$ begin
  -- La crea Supabase (activar RLS al crear tablas); no existe en una base local.
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

-- Sin sesión no hace falta saber si hay segundo paso; las reglas que la usan son solo para usuarios con sesión.
revoke execute on function public.mfa_ok() from anon;
-- Solo la usan otras funciones del servidor; la web sabe si eres moderador por my_profile.
revoke execute on function public.is_moderator() from public, anon, authenticated;

-- Clave primaria para los intentos de código de amistad.
alter table public.friend_code_tries add column if not exists id bigint generated always as identity primary key;

-- Índices para las claves ajenas: borrar una cuenta, un juego o un objeto de la tienda no recorre tablas enteras.
create index if not exists game_platforms_platform on public.game_platforms (platform_id);
create index if not exists game_genres_genre on public.game_genres (genre_id);
create index if not exists game_companies_company on public.game_companies (company_id);
create index if not exists user_items_item on public.user_items (item_id);
create index if not exists profiles_banner on public.profiles (banner);
create index if not exists messages_game on public.messages (game_id) where game_id is not null;
create index if not exists reports_resolved_by on public.reports (resolved_by) where resolved_by is not null;
create index if not exists moderation_log_moderator on public.moderation_log (moderator);
