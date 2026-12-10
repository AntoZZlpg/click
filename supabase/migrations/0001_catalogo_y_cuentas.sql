-- CLICK!: catálogo de juegos de Switch y Switch 2 (importado de IGDB) y cuentas de usuario.
--
-- Quién puede qué:
--   · Cualquiera (anon) y los usuarios con cuenta leen el catálogo. Nadie lo escribe
--     salvo el importador, que entra con service_role.
--   · Cada usuario lee y cambia solo su perfil y su lista de juegos (RLS).
--   · Borrar la cuenta (auth.users) borra su perfil y su lista.

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists fuzzystrmatch with schema extensions;

-- Texto normalizado para buscar: minúsculas y sin tildes («Pokémon» → «pokemon»).
create or replace function public.norm(t text) returns text
language sql immutable parallel safe set search_path = '' as
$$ select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, ''))) $$;

-- ---------- Catálogo ----------
create table public.platforms (
  id integer primary key,              -- id de IGDB (130 = Switch)
  slug text not null unique,
  name text not null
);

create table public.genres (
  id integer primary key,              -- id de IGDB
  slug text not null unique,
  name_en text not null,
  name_es text                         -- traducción propia; si falta se usa name_en
);

create table public.companies (
  id integer primary key,              -- id de IGDB
  name text not null
);

create table public.games (
  id bigint primary key,               -- id de IGDB
  slug text not null unique,           -- para la dirección /juego/<slug>
  title text not null,
  summary_en text,                     -- resumen de IGDB (en inglés)
  blurb_es text,                       -- descripción propia en español, si la hay
  first_release date,
  game_type smallint,                  -- juego principal, remake, remaster, port…
  cover_id text,                       -- image_id de IGDB: la imagen se sirve desde su CDN
  artwork_ids text[] not null default '{}',
  screenshot_ids text[] not null default '{}',
  critic_score smallint check (critic_score between 0 and 100),
  critic_count integer,
  user_score smallint check (user_score between 0 and 100),
  user_count integer,
  players_max smallint,
  modes text[] not null default '{}',  -- single, multi, coop, online…
  hours_main smallint,
  hours_complete smallint,
  igdb_url text,
  igdb_updated_at timestamptz,
  imported_at timestamptz not null default now(),
  search_text text generated always as (public.norm(title)) stored
);
create index games_search_trgm on public.games using gin (search_text extensions.gin_trgm_ops);
create index games_first_release on public.games (first_release desc nulls last);
create index games_critic_score on public.games (critic_score desc nulls last);

create table public.game_platforms (
  game_id bigint not null references public.games on delete cascade,
  platform_id integer not null references public.platforms,
  release_date date,
  date_precision text check (date_precision in ('day', 'month', 'quarter', 'year', 'tbd')),
  primary key (game_id, platform_id)
);
create index game_platforms_release on public.game_platforms (release_date);

create table public.game_genres (
  game_id bigint not null references public.games on delete cascade,
  genre_id integer not null references public.genres,
  primary key (game_id, genre_id)
);

create table public.game_companies (
  game_id bigint not null references public.games on delete cascade,
  company_id integer not null references public.companies,
  role text not null check (role in ('developer', 'publisher')),
  primary key (game_id, company_id, role)
);

-- Una fila por juego, lista para pintar su caja en el catálogo.
create view public.game_cards with (security_invoker = true) as
select g.id, g.slug, g.title, g.first_release, g.cover_id, g.critic_score, g.players_max, g.hours_main, g.modes,
       coalesce(array_agg(distinct p.slug) filter (where p.slug is not null), '{}') as platforms,
       coalesce(array_agg(distinct coalesce(ge.name_es, ge.name_en)) filter (where ge.id is not null), '{}') as genres,
       (select c.name from public.game_companies gc join public.companies c on c.id = gc.company_id
         where gc.game_id = g.id and gc.role = 'developer' order by c.name limit 1) as developer
from public.games g
left join public.game_platforms gp on gp.game_id = g.id
left join public.platforms p on p.id = gp.platform_id
left join public.game_genres gg on gg.game_id = g.id
left join public.genres ge on ge.id = gg.genre_id
group by g.id;

-- Búsqueda: cada palabra tiene que aparecer en el título, tal cual o con una errata
-- (letras cambiadas o de más). Primero los que la contienen tal cual, luego por parecido.
create or replace function public.search_games(q text, lim integer default 40)
returns setof public.game_cards
language sql stable set search_path = '' as
$$
  with words as (
    select w from unnest(regexp_split_to_array(public.norm(q), '[^a-z0-9]+')) as w where w <> ''
  ),
  scored as (
    select g.id,
      (select bool_and(g.search_text like '%' || w || '%') from words) as exact,
      (select bool_and(
          g.search_text like '%' || w || '%'
          or exists (select 1 from unnest(regexp_split_to_array(g.search_text, '[^a-z0-9]+')) as tw
                     where length(w) >= 4 and tw <> ''
                       and extensions.levenshtein_less_equal(w, tw, case when length(w) >= 5 then 2 else 1 end)
                           <= case when length(w) >= 5 then 2 else 1 end)
        ) from words) as fuzzy,
      extensions.similarity(public.norm(q), g.search_text) as sim
    from public.games g
    where exists (select 1 from words)
  )
  select c.* from scored s join public.game_cards c on c.id = s.id
  where s.fuzzy
  order by s.exact desc, s.sim desc, c.critic_score desc nulls last
  limit greatest(1, least(lim, 100))
$$;

-- ---------- Cuentas ----------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  coins integer not null default 0 check (coins >= 0),
  created_at timestamptz not null default now()
);

create table public.user_games (
  user_id uuid not null references auth.users on delete cascade,
  game_id bigint not null references public.games on delete cascade,
  fav boolean not null default false,
  own boolean not null default false,
  done boolean not null default false,
  wish boolean not null default false,  -- «Los espero», para los lanzamientos
  rating smallint check (rating between 1 and 10),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);
create index user_games_game on public.user_games (game_id);

-- Al registrarse, cada usuario recibe su perfil vacío.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as
$$ begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Permisos ----------
alter table public.platforms enable row level security;
alter table public.genres enable row level security;
alter table public.companies enable row level security;
alter table public.games enable row level security;
alter table public.game_platforms enable row level security;
alter table public.game_genres enable row level security;
alter table public.game_companies enable row level security;
alter table public.profiles enable row level security;
alter table public.user_games enable row level security;

create policy "catálogo público" on public.platforms for select to anon, authenticated using (true);
create policy "catálogo público" on public.genres for select to anon, authenticated using (true);
create policy "catálogo público" on public.companies for select to anon, authenticated using (true);
create policy "catálogo público" on public.games for select to anon, authenticated using (true);
create policy "catálogo público" on public.game_platforms for select to anon, authenticated using (true);
create policy "catálogo público" on public.game_genres for select to anon, authenticated using (true);
create policy "catálogo público" on public.game_companies for select to anon, authenticated using (true);

create policy "leo mi perfil" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "cambio mi perfil" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "leo mi lista" on public.user_games for select to authenticated using (user_id = (select auth.uid()));
create policy "añado a mi lista" on public.user_games for insert to authenticated with check (user_id = (select auth.uid()));
create policy "cambio mi lista" on public.user_games for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "quito de mi lista" on public.user_games for delete to authenticated using (user_id = (select auth.uid()));

revoke all on all tables in schema public from anon, authenticated;
grant select on public.platforms, public.genres, public.companies, public.games,
  public.game_platforms, public.game_genres, public.game_companies, public.game_cards to anon, authenticated;
grant select, update (username, coins) on public.profiles to authenticated;
grant select, insert, update, delete on public.user_games to authenticated;
grant all on all tables in schema public to service_role;
grant execute on function public.search_games(text, integer), public.norm(text) to anon, authenticated;
