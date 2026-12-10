-- Lo que necesita la web: un catálogo ya calculado (rápido con 20.000+ juegos),
-- sin ediciones repetidas, y que cada usuario pueda borrar su cuenta.

-- Edición especial de otro juego (version_parent en IGDB)
alter table public.games add column parent_id bigint;

-- Una fila por juego, lista para pintar. Se rehace al terminar cada importación.
-- Las ediciones especiales no salen aparte si el juego principal está en el catálogo.
create materialized view public.catalog as
select g.id, g.slug, g.title, g.first_release,
       extract(year from g.first_release)::int as year,
       g.cover_id, g.critic_score, g.user_score, g.players_max, g.hours_main, g.modes,
       coalesce((select array_agg(p.slug order by p.id) from public.game_platforms gp
                 join public.platforms p on p.id = gp.platform_id where gp.game_id = g.id), '{}') as platforms,
       coalesce((select array_agg(coalesce(ge.name_es, ge.name_en) order by ge.id) from public.game_genres gg
                 join public.genres ge on ge.id = gg.genre_id where gg.game_id = g.id), '{}') as genres,
       (select c.name from public.game_companies gc join public.companies c on c.id = gc.company_id
         where gc.game_id = g.id and gc.role = 'developer' order by c.name limit 1) as developer,
       -- Popularidad: votos de jugadores y, con más peso, reseñas de la crítica
       coalesce(g.user_count, 0) + 3 * coalesce(g.critic_count, 0) as popularity,
       g.search_text
from public.games g
where not exists (select 1 from public.games p where p.id = g.parent_id);

create unique index catalog_id on public.catalog (id);
create index catalog_popularity on public.catalog (popularity desc, id);
create index catalog_score on public.catalog (critic_score desc nulls last, id);
create index catalog_release on public.catalog (first_release desc nulls last, id);
create index catalog_platforms on public.catalog using gin (platforms);
create index catalog_genres on public.catalog using gin (genres);
create index catalog_search on public.catalog using gin (search_text extensions.gin_trgm_ops);

grant select on public.catalog to anon, authenticated, service_role;

create or replace function public.refresh_catalog() returns void
language sql security definer set search_path = '' as
$$ refresh materialized view concurrently public.catalog $$;
revoke all on function public.refresh_catalog() from public, anon, authenticated;
grant execute on function public.refresh_catalog() to service_role;

-- La búsqueda ahora mira el catálogo (y así tampoco repite ediciones)
drop function public.search_games(text, integer);
drop view public.game_cards;
create function public.search_games(q text, lim integer default 40)
returns setof public.catalog
language sql stable set search_path = '' as
$$
  with words as (
    select w from unnest(regexp_split_to_array(public.norm(q), '[^a-z0-9]+')) as w where w <> ''
  ),
  scored as (
    select c.id,
      (select bool_and(c.search_text like '%' || w || '%') from words) as exact,
      (select bool_and(
          c.search_text like '%' || w || '%'
          or exists (select 1 from unnest(regexp_split_to_array(c.search_text, '[^a-z0-9]+')) as tw
                     where length(w) >= 4 and tw <> ''
                       and extensions.levenshtein_less_equal(w, tw, case when length(w) >= 5 then 2 else 1 end)
                           <= case when length(w) >= 5 then 2 else 1 end)
        ) from words) as fuzzy,
      extensions.similarity(public.norm(q), c.search_text) as sim
    from public.catalog c
    where exists (select 1 from words)
  )
  select c.* from scored s join public.catalog c on c.id = s.id
  where s.fuzzy
  order by s.exact desc, s.sim desc, c.popularity desc
  limit greatest(1, least(lim, 100))
$$;
grant execute on function public.search_games(text, integer) to anon, authenticated;

-- Borrar mi cuenta (RGPD): se lleva con ella el perfil y la lista
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = '' as
$$ delete from auth.users where id = (select auth.uid()) $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
