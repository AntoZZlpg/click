-- Errores de la web: cuando algo falla en el navegador de alguien, js/errors.js lo apunta aquí
-- (solo la página y el mensaje, sin datos personales) y moderación lo ve en su página.

create table if not exists public.client_errors (
  day date not null default current_date,
  page text not null,
  message text not null,
  count integer not null default 1,
  last_at timestamptz not null default now(),
  primary key (day, page, message)
);
alter table public.client_errors enable row level security;
revoke all on public.client_errors from anon, authenticated;
grant all on public.client_errors to service_role;

-- Cualquiera (con o sin sesión) puede apuntar un error. Se limpia y se recorta, y cada día
-- se apuntan como mucho 300 errores distintos; los ya apuntados se siguen contando.
create or replace function public.log_client_error(p_page text, p_message text) returns void
language plpgsql security definer set search_path = '' as
$$
declare
  pg text := left(split_part(split_part(coalesce(p_page, ''), '?', 1), '#', 1), 80);
  msg text := coalesce(p_message, '');
begin
  if pg !~ '^/[A-Za-z0-9/._-]*$' then pg := '/?'; end if;
  msg := regexp_replace(msg, '[^\s@]+@[^\s@]+', '<correo>', 'g');
  msg := regexp_replace(msg, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', '<id>', 'g');
  msg := regexp_replace(msg, '[A-Za-z0-9_-]{32,}', '<clave>', 'g');
  msg := regexp_replace(msg, '[0-9]{6,}', '<número>', 'g');
  msg := left(btrim(regexp_replace(msg, '\s+', ' ', 'g')), 300);
  if msg = '' then return; end if;

  update public.client_errors e set count = least(e.count + 1, 1000000), last_at = now()
    where e.day = current_date and e.page = pg and e.message = msg;
  if found then return; end if;
  if (select count(*) from public.client_errors e where e.day = current_date) >= 300 then return; end if;
  insert into public.client_errors (page, message) values (pg, msg)
    on conflict (day, page, message) do update set count = least(public.client_errors.count + 1, 1000000), last_at = now();
end
$$;
revoke all on function public.log_client_error(text, text) from public;
grant execute on function public.log_client_error(text, text) to anon, authenticated;

-- Moderación ve los de la última semana, del más reciente al más antiguo.
create or replace function public.mod_errors() returns jsonb
language plpgsql stable security definer set search_path = '' as
$$
begin
  if auth.uid() is null then raise exception 'sin_sesion'; end if;
  if not public.is_moderator() then raise exception 'no_moderador'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('day', e.day, 'page', e.page, 'message', e.message, 'count', e.count, 'last_at', e.last_at)
                     order by e.last_at desc)
    from (select * from public.client_errors e where e.day > current_date - 7 order by e.last_at desc limit 100) e), '[]'::jsonb);
end
$$;
revoke all on function public.mod_errors() from public, anon;
grant execute on function public.mod_errors() to authenticated;
