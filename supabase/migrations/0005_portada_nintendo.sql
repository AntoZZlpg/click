-- Juegos para la fila del inicio. Ordenar solo por popularidad la llenaba de ports
-- de otras consolas (traen los votos de su versión original). Aquí, de cada tres
-- juegos, dos son de Nintendo (o The Pokémon Company) y uno de otra compañía,
-- todos de los últimos tres años y ya a la venta. Los remakes, remasters y ports van
-- detrás de los juegos nuevos de su grupo: sus votos son, sobre todo, del original.
create or replace function public.featured_games(n integer default 12, day date default current_date)
returns setof public.catalog
language sql stable set search_path = '' as
$$
  with recent as (
    select c.*,
      exists (select 1 from public.game_companies gc join public.companies co on co.id = gc.company_id
              where gc.game_id = c.id and gc.role = 'publisher'
                and (co.name like 'Nintendo%' or co.name = 'The Pokémon Company')) as nintendo,
      coalesce(g.game_type in (8, 9, 11), false) as rerelease
    from public.catalog c join public.games g on g.id = c.id
    where c.first_release between (day - interval '3 years')::date and day
  ),
  ranked as (
    select r.*, row_number() over (partition by r.nintendo order by r.rerelease, r.popularity desc, r.id) - 1 as k
    from recent r
  )
  -- Nintendo en los puestos 0, 1.5, 3, 4.5…; los demás en 2, 5, 8…  →  N N O N N O
  select id, slug, title, first_release, year, cover_id, critic_score, user_score, players_max,
         hours_main, modes, platforms, genres, developer, popularity, search_text
  from ranked
  order by case when nintendo then k * 1.5 else k * 3 + 2 end
  limit greatest(1, least(n, 48))
$$;
grant execute on function public.featured_games(integer, date) to anon, authenticated;
