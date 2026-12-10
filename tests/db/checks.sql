-- Comprobaciones de la base de datos. Cada una lanza un error si falla.
\set ON_ERROR_STOP on
create or replace function pg_temp.ok(cond boolean, what text) returns void language plpgsql as
  $$ begin if not coalesce(cond, false) then raise exception 'FALLA: %', what; end if; end $$;

-- Datos de ejemplo (como los dejaría el importador, que usa service_role)
insert into platforms (id, slug, name) values (130, 'switch', 'Nintendo Switch'), (508, 'switch-2', 'Nintendo Switch 2');
insert into genres (id, slug, name_en, name_es) values (31, 'adventure', 'Adventure', 'Aventura');
insert into companies (id, name) values (1, 'Nintendo EPD');
insert into games (id, slug, title, first_release, cover_id, critic_score)
  values (119388, 'the-legend-of-zelda-tears-of-the-kingdom', 'The Legend of Zelda: Tears of the Kingdom', '2023-05-12', 'co5vmg', 96),
         (191692, 'pokemon-scarlet', 'Pokémon Scarlet', '2022-11-18', 'co5sfb', 72);
insert into game_platforms (game_id, platform_id, release_date, date_precision) values (119388, 130, '2023-05-12', 'day'), (191692, 130, '2022-11-18', 'day');
-- Una edición especial del mismo juego: no sale aparte en el catálogo
insert into games (id, slug, title, parent_id, critic_score) values (300000, 'totk-collectors', 'The Legend of Zelda: Tears of the Kingdom - Collector''s Edition', 119388, null);
insert into game_platforms values (300000, 130, '2023-05-12', 'day');
insert into game_genres values (119388, 31);
insert into game_companies values (119388, 1, 'developer');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'a@ejemplo.test'), ('00000000-0000-0000-0000-00000000000b', 'b@ejemplo.test');

select pg_temp.ok((select count(*) = 2 from profiles), 'cada usuario nuevo tiene su perfil');
update games set user_count = 900, critic_count = 30 where id = 119388;
update games set user_count = 100, critic_count = 10 where id = 191692;
refresh materialized view public.catalog;
select pg_temp.ok((select count(*) = 2 from catalog), 'las ediciones especiales no salen aparte');
select pg_temp.ok((select platforms = '{switch}' and genres = '{Aventura}' and developer = 'Nintendo EPD' and year = 2023
  from catalog where id = 119388), 'cada fila trae consolas, géneros, estudio y año');
select pg_temp.ok((select array_agg(id order by popularity desc) = '{119388,191692}' from catalog), 'popularidad: primero el más valorado');

-- Visitante sin cuenta: puede leer el catálogo, no puede escribir nada
set role anon;
select pg_temp.ok((select count(*) = 3 from games), 'anon lee los juegos (también las ediciones)');
select pg_temp.ok((select count(*) = 1 from game_genres), 'anon lee los géneros de cada juego');
reset role;
do $$ declare n int; begin
  set local role anon;
  begin select count(*) into n from user_games; if n > 0 then raise exception 'anon ve listas ajenas'; end if;
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  set local role anon;
  begin insert into games (id, slug, title) values (1, 'x', 'x'); raise exception 'anon pudo escribir';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Usuario A guarda sus juegos
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into user_games (user_id, game_id, fav, own) values (auth.uid(), 119388, true, true);
update user_games set done = true where game_id = 119388;
select pg_temp.ok((select done from user_games where game_id = 119388), 'A puede marcar terminado');
update profiles set coins = 12 where id = auth.uid();
select pg_temp.ok((select coins = 12 from profiles where id = auth.uid()), 'A guarda sus monedas');

-- Verificación en dos pasos: quien la tiene activada necesita el segundo paso (aal2) para ver y cambiar sus datos
set request.jwt.claims = '{"aal":"aal1"}';
select pg_temp.ok((select count(*) = 1 from user_games), 'sin verificación en dos pasos, aal1 basta');
reset role;
insert into auth.mfa_factors values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'unverified');
set role authenticated;
select pg_temp.ok((select count(*) = 1 from user_games), 'un factor sin verificar no exige nada');
reset role;
update auth.mfa_factors set status = 'verified';
set role authenticated;
select pg_temp.ok((select count(*) = 0 from user_games), 'con la verificación activada, aal1 no ve la lista');
update profiles set coins = 50 where id = auth.uid();
do $$ begin
  insert into user_games (user_id, game_id, own) values (auth.uid(), 191692, true);
  raise exception 'con aal1 se pudo añadir a la lista';
exception when insufficient_privilege then null; end $$;
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.ok((select coins = 12 from profiles where id = auth.uid()), 'con aal1 no se pudo cambiar el perfil');
select pg_temp.ok((select count(*) = 1 from user_games), 'con aal2 se ve la lista');
update profiles set coins = 13 where id = auth.uid();
select pg_temp.ok((select coins = 13 from profiles where id = auth.uid()), 'con aal2 se cambia el perfil');
update profiles set coins = 12 where id = auth.uid();
reset role;
delete from auth.mfa_factors;
set role authenticated;
set request.jwt.claims = '';

-- Usuario B no ve ni toca lo de A
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select count(*) = 0 from user_games), 'B no ve la lista de A');
update profiles set coins = 999 where id = '00000000-0000-0000-0000-00000000000a';
reset role;
select pg_temp.ok((select coins = 12 from profiles where id = '00000000-0000-0000-0000-00000000000a'), 'B no cambia las monedas de A');
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
  begin insert into user_games (user_id, game_id, fav) values ('00000000-0000-0000-0000-00000000000a', 191692, true); raise exception 'B escribió en la lista de A';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Búsqueda: sin tildes, con palabras sueltas y con alguna errata
select pg_temp.ok((select title from search_games('pokemon') limit 1) = 'Pokémon Scarlet', 'pokemon encuentra Pokémon');
select pg_temp.ok((select title from search_games('zelda tears') limit 1) = 'The Legend of Zelda: Tears of the Kingdom', 'varias palabras');
select pg_temp.ok((select title from search_games('zleda') limit 1) = 'The Legend of Zelda: Tears of the Kingdom', 'tolera una errata');
select pg_temp.ok((select count(*) = 1 from search_games('zelda')), 'la búsqueda tampoco repite ediciones');
set role anon;
select pg_temp.ok((select count(*) = 2 from catalog), 'anon lee el catálogo');
reset role;
do $$ begin
  set local role anon;
  begin perform public.refresh_catalog(); raise exception 'anon pudo rehacer el catálogo';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Cada usuario puede borrar su propia cuenta, y solo la suya
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.delete_my_account();
reset role;
select pg_temp.ok((select count(*) = 1 from auth.users), 'B borró su cuenta y la de A sigue');
-- Borrar la cuenta borra sus datos
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select count(*) = 0 from user_games), 'al borrar la cuenta se borra su lista');
select pg_temp.ok((select count(*) = 0 from profiles), 'y su perfil');
-- El estado del importador es solo para el servidor
select pg_temp.ok((select after_id = 0 and since is null from import_state where id = 1), 'el importador empieza desde cero');
do $$ declare n int; begin
  set local role authenticated;
  begin select count(*) into n from import_state; raise exception 'un usuario lee el estado del importador';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Portada: de cada tres juegos, dos de Nintendo y uno de otra compañía; solo de los últimos 3 años y ya a la venta
insert into companies (id, name) values (2, 'Nintendo'), (3, 'Otra Editora');
insert into games (id, slug, title, first_release, user_count) values
  (401, 'n1', 'Nintendo A', '2025-06-05', 50), (402, 'n2', 'Nintendo B', '2025-07-17', 40),
  (403, 't1', 'Port A', '2026-08-28', 1000), (404, 't2', 'Port B', '2026-01-01', 900),
  (405, 'n3', 'Nintendo futuro', '2027-03-01', 999), (406, 'n4', 'Nintendo viejo', '2020-03-20', 999);
-- Un clásico relanzado: sus votos vienen del original, así que va detrás de los juegos nuevos
insert into games (id, slug, title, first_release, user_count, game_type) values (407, 'n5', 'Nintendo clásico', '2026-02-27', 5000, 8);
insert into game_platforms values (407, 130, '2026-02-27', 'day');
insert into game_companies values (407, 2, 'publisher');
insert into game_platforms values (401, 508, '2025-06-05', 'day'), (402, 508, '2025-07-17', 'day'), (403, 508, '2026-08-28', 'day'),
  (404, 130, '2026-01-01', 'day'), (405, 508, '2027-03-01', 'day'), (406, 130, '2020-03-20', 'day');
insert into game_companies values (401, 2, 'publisher'), (402, 2, 'publisher'), (405, 2, 'publisher'), (406, 2, 'publisher'), (403, 3, 'publisher'), (404, 3, 'publisher');
refresh materialized view public.catalog;
set role anon;
select pg_temp.ok((select array_agg(id) = '{401,402,403,407,404}' from featured_games(12, '2026-12-10')), 'portada: Nintendo primero, luego de otras; nada futuro ni viejo; los relanzamientos detrás');
select pg_temp.ok((select count(*) = 2 from featured_games(2, '2026-12-10')), 'portada: respeta el número pedido');
reset role;

select 'todo bien' as resultado;
