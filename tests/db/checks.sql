-- Comprobaciones de la base de datos. Cada una lanza un error si falla.
\set ON_ERROR_STOP on
create or replace function pg_temp.ok(cond boolean, what text) returns void language plpgsql as
  $$ begin if not coalesce(cond, false) then raise exception 'FALLA: %', what; end if; end $$;
-- La orden q tiene que fallar con ese mensaje (o ese código de error)
create or replace function pg_temp.fails(q text, code text, what text) returns void language plpgsql as $$
begin
  begin execute q;
  exception when others then
    if sqlerrm = code or sqlstate = code then return; end if;
    raise exception 'FALLA: % (salió «%»)', what, sqlerrm;
  end;
  raise exception 'FALLA: % (no dio error)', what;
end $$;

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
select pg_temp.ok((select (my_profile()->>'coins')::int = 0), 'A lee su perfil');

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
select pg_temp.ok((select count(*) = 0 from profiles), 'con aal1 no se ve el perfil');
select pg_temp.fails('select my_profile()', 'aal2', 'con aal1 no se lee el perfil');
select pg_temp.fails('select earn_coins(1)', 'aal2', 'con aal1 no se ganan monedas');
select pg_temp.fails($q$select buy_item('x-gafas')$q$, 'aal2', 'con aal1 no se compra');
select pg_temp.fails($q$select update_profile('Ana', '{}', 'b-cielo', '{}')$q$, 'aal2', 'con aal1 no se cambia el perfil');
select pg_temp.fails('select claim_guest_coins(5)', 'aal2', 'con aal1 no se traen monedas');
do $$ begin
  insert into user_games (user_id, game_id, own) values (auth.uid(), 191692, true);
  raise exception 'con aal1 se pudo añadir a la lista';
exception when insufficient_privilege then null; end $$;
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.ok((select count(*) = 1 from user_games), 'con aal2 se ve la lista');
select pg_temp.ok((select (my_profile()->>'coins')::int = 0), 'con aal2 se lee el perfil');
reset role;
delete from auth.mfa_factors;
set role authenticated;
set request.jwt.claims = '';

-- Usuario B no ve ni toca lo de A
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select count(*) = 0 from user_games), 'B no ve la lista de A');
select pg_temp.fails($q$update profiles set coins = 999 where id = '00000000-0000-0000-0000-00000000000a'$q$, '42501', 'B no cambia las monedas de A');
reset role;
do $$ begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
  begin insert into user_games (user_id, game_id, fav) values ('00000000-0000-0000-0000-00000000000a', 191692, true); raise exception 'B escribió en la lista de A';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ---------- Perfil, monedas y tienda ----------
select pg_temp.ok((select bool_and(friend_code ~ '^CK-[0-9]{8}$') from profiles), 'cada perfil tiene un código de amigo CK-########');
select pg_temp.ok((select count(distinct friend_code) = count(*) from profiles), 'los códigos de amigo no se repiten');
set role anon;
select pg_temp.ok((select count(*) > 50 from shop_items), 'todos ven lo que hay en la tienda');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.fails('update profiles set coins = 999 where id = auth.uid()', '42501', 'nadie cambia sus monedas a mano');
select pg_temp.fails($q$update profiles set friend_code = 'CK-00000000' where id = auth.uid()$q$, '42501', 'el código de amigo no se cambia');
select pg_temp.fails($q$insert into user_items values (auth.uid(), 'x-corona')$q$, '42501', 'nadie se regala piezas');
select pg_temp.ok((select update_profile('  Ana   la  Rápida ', '{"hair":"h-pincho"}', 'b-cielo', '{119388}')->>'display_name' = 'Ana la Rápida'), 'el nombre se guarda limpio');
select pg_temp.ok((select my_profile()->'avatar' = '{"hair":"h-pincho"}' and my_profile()->'showcase' = '[119388]'), 'se guardan el avatar y la vitrina');
select pg_temp.fails($q$select update_profile('ab', '{}', 'b-cielo', '{}')$q$, 'nombre', 'nombre demasiado corto');
select pg_temp.fails($q$select update_profile('P.u.t.a', '{}', 'b-cielo', '{}')$q$, 'nombre', 'nombre con signos raros');
select pg_temp.fails($q$select update_profile('Put4 000', '{}', 'b-cielo', '{}')$q$, 'palabra', 'insulto disfrazado');
select pg_temp.fails($q$select update_profile('SHIIIT', '{}', 'b-cielo', '{}')$q$, 'palabra', 'insulto en inglés con letras repetidas');
select pg_temp.ok((select update_profile('Calcetín', '{}', 'b-cielo', '{}')->>'display_name' = 'Calcetín'), 'una palabra normal vale');
select pg_temp.fails($q$select update_profile('Ana', '{"hair":"h-corona-de-oro"}', 'b-cielo', '{}')$q$, 'pieza', 'pieza que no existe');
select pg_temp.fails($q$select update_profile('Ana', '{"hair":"m-sonrisa"}', 'b-cielo', '{}')$q$, 'pieza', 'pieza de otro hueco');
select pg_temp.fails($q$select update_profile('Ana', '{"nope":"x"}', 'b-cielo', '{}')$q$, 'pieza', 'hueco que no existe');
select pg_temp.fails($q$select update_profile('Ana', '[1]', 'b-cielo', '{}')$q$, 'pieza', 'avatar que no es un objeto');
select pg_temp.fails($q$select update_profile('Ana', '{"mouth":"m-colmillo"}', 'b-cielo', '{}')$q$, 'pieza', 'pieza de pago sin comprar');
select pg_temp.fails($q$select update_profile('Ana', '{}', 'b-arcoiris', '{}')$q$, 'banner', 'fondo de pago sin comprar');
select pg_temp.fails($q$select update_profile('Ana', '{}', 'g-cian', '{}')$q$, 'banner', 'el fondo del avatar no es un banner');
select pg_temp.fails($q$select update_profile('Ana', '{}', 'b-cielo', '{119388,191692,119388}')$q$, 'vitrina', 'juegos repetidos');
select pg_temp.fails($q$select update_profile('Ana', '{}', 'b-cielo', '{1,2,3,4}')$q$, 'vitrina', 'más de 3 juegos');
select pg_temp.fails($q$select update_profile('Ana', '{}', 'b-cielo', '{999999}')$q$, 'vitrina', 'juego que no está en el catálogo');
-- Monedas: 1 por segundo desde la última vez (como mucho 60 guardadas) y 300 al día
reset role;
update profiles set earn_from = now() - interval '10 seconds' where id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select pg_temp.ok((select (earn_coins(50)->>'granted')::int = 10), 'en 10 segundos se ganan como mucho 10 monedas');
select pg_temp.ok((select (earn_coins(50)->>'granted')::int = 0), 'justo después, ninguna');
select pg_temp.ok((select (earn_coins(-5)->>'granted')::int = 0), 'un número negativo no quita monedas');
reset role;
update profiles set earn_from = null, coins_today = 299, coins_day = current_date where id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select pg_temp.ok((select r->>'granted' = '1' and r->>'left' = '0' from earn_coins(5) r), 'tope de 300 al día');
reset role;
update profiles set earn_from = null, coins_today = 300, coins_day = current_date - 1 where id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select pg_temp.ok((select (earn_coins(3)->>'granted')::int = 3), 'al día siguiente se vuelve a ganar');
select pg_temp.ok((select (my_profile()->>'coins')::int = 14), 'las monedas ganadas se suman');
-- Tienda
select pg_temp.fails($q$select buy_item('m-colmillo')$q$, 'sin_monedas', 'sin monedas no se compra');
select pg_temp.ok((select (my_profile()->>'coins')::int = 14), 'al fallar la compra no se pierden monedas');
select pg_temp.fails($q$select buy_item('zzz')$q$, 'no_existe', 'no se compra lo que no existe');
select pg_temp.fails($q$select buy_item('h-corto')$q$, 'gratis', 'lo gratis no se compra');
reset role;
update profiles set coins = 100 where id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select pg_temp.ok((select r->>'coins' = '60' and r->'items' = '["m-colmillo"]' from buy_item('m-colmillo') r), 'comprar resta el precio y da la pieza');
select pg_temp.ok((select my_profile()->'items' = '["m-colmillo"]'), 'la pieza comprada sale en el perfil');
select pg_temp.fails($q$select buy_item('m-colmillo')$q$, 'ya_es_tuyo', 'no se compra dos veces');
select pg_temp.ok((select update_profile('Ana', '{"mouth":"m-colmillo"}', 'b-cielo', '{}')->'avatar' = '{"mouth":"m-colmillo"}'), 'una pieza comprada se puede poner');
-- Monedas de invitado: hasta 100, una sola vez por cuenta
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select count(*) = 0 from user_items), 'B no ve las compras de A');
select pg_temp.ok((select r->>'claimed' = '100' and r->>'coins' = '100' from claim_guest_coins(250) r), 'se traen como mucho 100 monedas de invitado');
select pg_temp.ok((select (claim_guest_coins(50)->>'claimed')::int = 0), 'y solo una vez');
reset role;
select pg_temp.ok((select coins = 60 from profiles where id = '00000000-0000-0000-0000-00000000000a'), 'B no cambia las monedas de A');

-- ---------- Amigos, bloqueos y recomendaciones ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000c', 'c@ejemplo.test');
update profiles set friend_code = 'CK-11111111' where id = '00000000-0000-0000-0000-00000000000a';
update profiles set friend_code = 'CK-22222222' where id = '00000000-0000-0000-0000-00000000000b';
update profiles set friend_code = 'CK-33333333' where id = '00000000-0000-0000-0000-00000000000c';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select update_profile('Beto', '{}', 'b-cielo', '{}');
select pg_temp.fails($q$insert into friendships values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')$q$, '42501', 'nadie se hace amigo a mano');
select pg_temp.fails($q$insert into friend_requests (from_id, to_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000a')$q$, '42501', 'las solicitudes solo por la función');
select pg_temp.fails($q$insert into messages (from_id, to_id, kind, game_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'game', 119388)$q$, '42501', 'los mensajes solo por la función');
select pg_temp.fails($q$insert into blocks values (auth.uid(), '00000000-0000-0000-0000-00000000000a')$q$, '42501', 'los bloqueos solo por la función');
select pg_temp.ok((select count(*) = 0 from messages), 'sin amistad no se ve ningún mensaje');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.ok((select send_friend_request('CK-11111111')->>'error' = 'sin_nombre'), 'sin nombre no se piden amistades');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select send_friend_request(' ck 2222 2222 ')->>'status' = 'sent'), 'el código se entiende con espacios y en minúsculas');
select pg_temp.ok((select send_friend_request('22222222')->>'error' = 'ya_enviada'), 'no se pide dos veces');
select pg_temp.ok((select send_friend_request('CK-11111111')->>'error' = 'eres_tu'), 'no te pides amistad a ti mismo');
select pg_temp.ok((select send_friend_request('CK-99999999')->>'error' = 'codigo'), 'un código que no existe');
select pg_temp.ok((select my_friends()->'outgoing'->0 = jsonb_build_object('id', (my_friends()->'outgoing'->0->'id'), 'code', 'CK-22222222')), 'las enviadas solo enseñan el código, no el nombre');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select jsonb_array_length(my_friends()->'incoming') = 1 and my_friends()->'incoming'->0->>'name' = 'Ana'), 'B ve la solicitud de A con su nombre');
select pg_temp.fails($q$select friend_profile('00000000-0000-0000-0000-00000000000a')$q$, 'no_amigo', 'con la solicitud pendiente aún no se ven las listas');
select pg_temp.ok((select send_friend_request('CK-11111111')->>'status' = 'friends'), 'si los dos se lo piden, son amigos');
reset role;
select pg_temp.ok((select count(*) = 1 from friendships) and (select count(*) = 0 from friend_requests), 'una sola amistad y ninguna solicitud');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select send_friend_request('CK-22222222')->>'error' = 'ya_amigos'), 'ya sois amigos');
select pg_temp.ok((select r->>'name' = 'Beto' and r->>'code' = 'CK-22222222' and jsonb_typeof(r->'lists'->'fav') = 'array' and not r ? 'coins' and not r ? 'email'
  from friend_profile('00000000-0000-0000-0000-00000000000b') r), 'un amigo ve el perfil y las listas, sin monedas ni correo');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select friend_profile('00000000-0000-0000-0000-00000000000a')->'lists' = '{"fav":[119388],"own":[119388],"done":[119388]}'), 'B ve las tres listas de A');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.fails($q$select friend_profile('00000000-0000-0000-0000-00000000000a')$q$, 'no_amigo', 'quien no es amigo no ve el perfil');
select pg_temp.fails($q$select recommend_game('00000000-0000-0000-0000-00000000000a', 119388)$q$, 'no_amigo', 'quien no es amigo no recomienda');
select pg_temp.fails($q$select conversation('00000000-0000-0000-0000-00000000000a')$q$, 'no_amigo', 'quien no es amigo no ve la conversación');
-- Recomendar
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select r->>'kind' = 'game' and r->>'game_id' = '119388' and r->>'mine' = 'true' from recommend_game('00000000-0000-0000-0000-00000000000b', 119388) r), 'recomendar devuelve la tarjeta');
select pg_temp.fails($q$select recommend_game('00000000-0000-0000-0000-00000000000b', 300000)$q$, 'juego', 'no se recomiendan ediciones especiales');
select pg_temp.fails($q$select recommend_game('00000000-0000-0000-0000-00000000000b', 424242)$q$, 'juego', 'ni juegos que no existen');
select pg_temp.ok((select jsonb_array_length(conversation('00000000-0000-0000-0000-00000000000b')) = 1), 'quien recomienda también lo ve');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select (my_friends()->'friends'->0->>'unread')::int = 1 and my_friends()->'friends'->0->>'name' = 'Ana'), 'B tiene una recomendación sin leer de Ana');
select pg_temp.ok((select c->0->>'mine' = 'false' and c->0->>'game_id' = '119388' and c->0->>'kind' = 'game'
  from conversation('00000000-0000-0000-0000-00000000000a') c), 'B ve la tarjeta del juego');
select pg_temp.ok((select (my_friends()->'friends'->0->>'unread')::int = 0), 'al verla deja de estar sin leer');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin for i in 1..19 loop perform recommend_game('00000000-0000-0000-0000-00000000000b', 191692); end loop; end $$;
select pg_temp.fails($q$select recommend_game('00000000-0000-0000-0000-00000000000b', 191692)$q$, 'muchos_mensajes', 'como mucho 20 recomendaciones por minuto');
reset role;
update messages set created_at = now() - interval '13 months' where game_id = 191692;
set role authenticated;
select recommend_game('00000000-0000-0000-0000-00000000000b', 191692);
reset role;
select pg_temp.ok((select count(*) = 2 from messages), 'las de hace más de 12 meses se borran');
set role authenticated;
-- Quitar y volver a ser amigos
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select remove_friend('00000000-0000-0000-0000-00000000000b');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.fails($q$select conversation('00000000-0000-0000-0000-00000000000a')$q$, 'no_amigo', 'al quitar al amigo deja de verse la conversación');
select pg_temp.ok((select jsonb_array_length(my_friends()->'friends') = 0), 'y deja de salir en amigos');
select send_friend_request('CK-11111111');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select answer_friend_request((my_friends()->'incoming'->0->>'id')::bigint, true);
select pg_temp.ok((select jsonb_array_length(my_friends()->'friends') = 1 and jsonb_array_length(my_friends()->'incoming') = 0), 'A acepta la solicitud');
select pg_temp.ok((select jsonb_array_length(conversation('00000000-0000-0000-0000-00000000000b')) = 2), 'al volver a ser amigos vuelve la conversación');
select pg_temp.fails('select answer_friend_request(424242, true)', 'no_existe', 'no se contesta una solicitud que no existe');
-- Bloquear
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select block_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.fails($q$select block_user(auth.uid())$q$, 'eres_tu', 'no te bloqueas a ti mismo');
select pg_temp.ok((select jsonb_array_length(my_friends()->'friends') = 0 and my_friends()->'blocked'->0->>'name' = 'Ana'), 'bloquear quita la amistad y la apunta en bloqueados');
select pg_temp.ok((select send_friend_request('CK-11111111')->>'error' = 'bloqueado'), 'quien bloquea tiene que desbloquear antes');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select send_friend_request('CK-22222222')->>'error' = 'codigo'), 'a quien está bloqueado no se le dice que lo está');
select pg_temp.fails($q$select friend_profile('00000000-0000-0000-0000-00000000000b')$q$, 'no_amigo', 'bloqueado no ve el perfil');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select unblock_user('00000000-0000-0000-0000-00000000000a');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select send_friend_request('CK-22222222')->>'status' = 'sent'), 'tras desbloquear se puede pedir otra vez');
select cancel_friend_request((my_friends()->'outgoing'->0->>'id')::bigint);
select pg_temp.ok((select jsonb_array_length(my_friends()->'outgoing') = 0), 'se puede cancelar una solicitud enviada');
-- Probar códigos al azar: 10 intentos por hora, aunque fallen
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select update_profile('Cata', '{}', 'b-cielo', '{}');
select pg_temp.ok((select send_friend_request('CK-0000000' || i)->>'error' = 'codigo'), 'código malo ' || i) from generate_series(0, 8) i;
select pg_temp.ok((select send_friend_request('CK-11111111')->>'error' = 'intentos'), 'el intento 11 de la hora no vale aunque el código sea bueno');
-- Con la verificación en dos pasos activada hace falta aal2
reset role;
insert into auth.mfa_factors values ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-00000000000c', 'verified');
set role authenticated;
set request.jwt.claims = '{"aal":"aal1"}';
select pg_temp.fails('select my_friends()', 'aal2', 'con aal1 no se ven los amigos');
select pg_temp.fails($q$select send_friend_request('CK-11111111')$q$, 'aal2', 'con aal1 no se piden amistades');
select pg_temp.fails($q$select recommend_game('00000000-0000-0000-0000-00000000000a', 119388)$q$, 'aal2', 'con aal1 no se recomienda');
set request.jwt.claims = '';
reset role;
delete from auth.mfa_factors;
-- Borrar una cuenta borra sus amistades, intentos y mensajes
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select send_friend_request('CK-11111111');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select answer_friend_request((my_friends()->'incoming'->0->>'id')::bigint, true);
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000c';
select pg_temp.ok((select count(*) = 0 from friend_code_tries where user_id = '00000000-0000-0000-0000-00000000000c'), 'al borrar la cuenta se borran sus intentos');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select send_friend_request('CK-33333333')->>'error' = 'codigo'), 'una cuenta borrada ya no tiene código');
reset role;

-- ---------- Chat ----------
-- Los mismos casos que comprueba el navegador (tests/chat-cases.json)
select pg_temp.ok(public.chat_problem(c->>'text') is not distinct from c->>'problem', 'filtro del chat: «' || left(c->>'text', 40) || '»')
  from jsonb_array_elements(:'chat_cases'::jsonb) c;
select pg_temp.ok(public.mask_words('eres un gilipollas jaja') = 'eres un ********** jaja', 'insulto tapado con asteriscos');
select pg_temp.ok(public.mask_words('Mi computadora es la PUTA leche, idiotas') = 'Mi computadora es la **** leche, *******', 'solo la palabra entera, también en plural y mayúsculas');
select pg_temp.ok(public.mask_words('Sh1t, se ha retrasado otra vez') = '****, se ha retrasado otra vez', 'disfrazado con números; «retrasado» de juegos no se tapa');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000d', 'd@ejemplo.test');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.fails($q$select chat_problem('x')$q$, '42501', 'los filtros son solo del servidor');
select pg_temp.fails($q$select send_message('00000000-0000-0000-0000-00000000000b', 'hola')$q$, 'normas', 'antes de chatear hay que aceptar las normas');
select accept_rules();
select pg_temp.ok((select my_profile()->>'rules_accepted' = 'true'), 'normas aceptadas');
select pg_temp.ok((select r->>'body' = 'hola Beto' and r->>'mine' = 'true' and r->>'kind' = 'text' and r->>'deleted' = 'false'
  from send_message('00000000-0000-0000-0000-00000000000b', E'  hola \n  Beto ') r), 'el mensaje se guarda limpio');
select pg_temp.ok((select send_message('00000000-0000-0000-0000-00000000000b', 'eres un gilipollas jaja')->>'body' = 'eres un ********** jaja'), 'los insultos llegan tapados');
select pg_temp.fails($q$select send_message('00000000-0000-0000-0000-00000000000b', 'mi tel 612 345 678')$q$, 'telefono', 'no se mandan teléfonos');
select pg_temp.fails($q$select send_message('00000000-0000-0000-0000-00000000000b', 'mira w w w . algo . com')$q$, 'enlace', 'no se mandan enlaces');
select pg_temp.fails($q$select send_message('00000000-0000-0000-0000-00000000000b', 'ana @ gmail . com')$q$, 'correo', 'no se mandan correos');
reset role;
select pg_temp.ok((select count(*) = 0 from messages where body ~ '612|algo|gmail'), 'lo rechazado no se guarda');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select update_profile('Dani', '{}', 'b-cielo', '{}');
select accept_rules();
select pg_temp.fails($q$select send_message('00000000-0000-0000-0000-00000000000a', 'hola')$q$, 'no_amigo', 'quien no es amigo no escribe');
select pg_temp.ok((select count(*) = 0 from messages), 'nadie ve mensajes de otros');
select pg_temp.ok((select not chat_visible('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')), 'nadie averigua si otros dos son amigos');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select count(*) >= 2 and bool_and(auth.uid() in (from_id, to_id)) from messages), 'cada uno ve sus mensajes (para el tiempo real)');
select pg_temp.fails($q$update messages set body = 'x' where to_id = auth.uid()$q$, '42501', 'nadie cambia mensajes a mano');
select pg_temp.fails($q$select delete_message((select max(id) from messages))$q$, 'no_existe', 'no se borran mensajes de otro');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select delete_message((select max(id) from messages where from_id = auth.uid()));
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.ok((select c->0->>'deleted' = 'true' and not c->0 ? 'body' and not c->0 ? 'game_id' and c->1->>'deleted' = 'false'
  from conversation('00000000-0000-0000-0000-00000000000a') c), 'un mensaje borrado sale como borrado y sin texto');
reset role;
select pg_temp.ok((select body is null and deleted_at is not null from messages where id = (select max(id) from messages)), 'el texto se borra de verdad');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select mark_read('00000000-0000-0000-0000-00000000000a');
select block_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*) = 0 from messages), 'tras bloquear no se ven los mensajes');
select unblock_user('00000000-0000-0000-0000-00000000000a');
select send_friend_request('CK-11111111');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select send_friend_request('CK-22222222')->>'status' = 'friends'), 'vuelven a ser amigos');
-- Páginas de 50: lo más nuevo primero y luego «ver anteriores»
reset role;
insert into messages (from_id, to_id, kind, body, created_at)
  select '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'text', 'm' || i, now() - interval '2 hours' from generate_series(1, 60) i;
set role authenticated;
select pg_temp.ok((select jsonb_array_length(conversation('00000000-0000-0000-0000-00000000000b')) = 50), 'la conversación llega de 50 en 50');
select pg_temp.ok((with p as (select conversation('00000000-0000-0000-0000-00000000000b') c)
  select jsonb_array_length(conversation('00000000-0000-0000-0000-00000000000b', (select (c->49->>'id')::bigint from p))) =
         (select count(*) - 50 from messages) from p), 'y con p_before llegan los anteriores');
-- Suspendido: entra y ve sus listas, pero no chatea, ni recomienda, ni pide amistad, ni cambia el nombre
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select send_friend_request('CK-11111111');
reset role;
update profiles set suspended_until = now() + interval '1 day' where id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.fails($q$select send_message('00000000-0000-0000-0000-00000000000b', 'hola')$q$, 'suspendido', 'suspendido no chatea');
select pg_temp.fails($q$select recommend_game('00000000-0000-0000-0000-00000000000b', 119388)$q$, 'suspendido', 'suspendido no recomienda');
select pg_temp.ok((select send_friend_request('CK-22222222')->>'error' = 'suspendido'), 'suspendido no pide amistad');
select pg_temp.fails($q$select answer_friend_request((my_friends()->'incoming'->0->>'id')::bigint, true)$q$, 'suspendido', 'suspendido no acepta amistades');
select pg_temp.fails($q$select update_profile('Otra', '{}', 'b-cielo', '{}')$q$, 'suspendido', 'suspendido no cambia el nombre');
select pg_temp.ok((select update_profile('Ana', '{}', 'b-cielo', '{}')->>'display_name' = 'Ana'), 'pero sí el resto del perfil');
select pg_temp.ok((select my_profile()->>'suspended_until' is not null), 'y sabe hasta cuándo');
select answer_friend_request((my_friends()->'incoming'->0->>'id')::bigint, false);
reset role;
update profiles set suspended_until = null where id = '00000000-0000-0000-0000-00000000000a';
-- Con la verificación en dos pasos activada hace falta aal2 también para leer mensajes
insert into auth.mfa_factors values ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-00000000000a', 'verified');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
set request.jwt.claims = '{"aal":"aal1"}';
select pg_temp.ok((select count(*) = 0 from messages), 'con aal1 no se leen mensajes');
select pg_temp.fails($q$select send_message('00000000-0000-0000-0000-00000000000b', 'hola')$q$, 'aal2', 'con aal1 no se chatea');
set request.jwt.claims = '';
reset role;
delete from auth.mfa_factors;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000d';

-- ---------- Denuncias y moderación ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select send_message('00000000-0000-0000-0000-00000000000b', 'eres un idiota');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.fails('select * from reports', '42501', 'nadie lee las denuncias directamente');
select pg_temp.fails($q$select report_message((select max(id) from messages where to_id = auth.uid()), 'x', null)$q$, 'motivo', 'motivo que no existe');
select pg_temp.fails($q$select report_message((select max(id) from messages where to_id = auth.uid()), 'acoso', repeat('a', 201))$q$, 'nota', 'nota de más de 200');
select report_message((select max(id) from messages where to_id = auth.uid()), 'acoso', 'me insulta');
select pg_temp.fails($q$select report_message((select max(id) from messages where to_id = auth.uid()), 'acoso', null)$q$, 'ya_denunciado', 'no se denuncia dos veces');
select report_name('00000000-0000-0000-0000-00000000000a', 'otro', null);
select pg_temp.fails($q$select report_name('00000000-0000-0000-0000-00000000000a', 'otro', null)$q$, 'ya_denunciado', 'ni el nombre dos veces');
select pg_temp.fails($q$select report_name('00000000-0000-0000-0000-0000000000ee', 'otro', null)$q$, 'no_existe', 'solo se denuncia a quien conoces');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.fails($q$select report_message((select max(id) from messages where from_id = auth.uid()), 'acoso', null)$q$, 'no_existe', 'solo se denuncia lo que te mandan');
reset role;
select pg_temp.ok((select snapshot->'message'->>'body' = 'eres un ******' and jsonb_array_length(snapshot->'context') between 1 and 10
  and snapshot->'target'->>'name' = 'Ana' and note = 'me insulta' from reports where kind = 'message'), 'la denuncia guarda el mensaje, lo de alrededor y el nombre');
select id as rep_msg from reports where kind = 'message' \gset
select id as rep_name from reports where kind = 'name' \gset
insert into moderators values ('00000000-0000-0000-0000-00000000000a');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
set request.jwt.claims = '{"aal":"aal1"}';
select pg_temp.fails('select mod_queue()', 'no_moderador', 'sin el segundo paso no se modera');
select pg_temp.ok((select m->>'moderator' = 'true' and m->>'needs_2fa' = 'true' and m->>'pending' = '0' from (select my_friends()->'mod' m) x),
  'el moderador sin segundo paso sabe que lo necesita');
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.ok((select m->>'needs_2fa' = 'false' and m->>'pending' = '2' from (select my_friends()->'mod' m) x), 'con aal2 ve cuántas hay');
select pg_temp.ok((select jsonb_array_length(q) = 2 and q->0->>'kind' = 'message' and q->0->'target'->>'name' = 'Ana'
  and (q->0->>'others')::int = 1 and not q->0 ? 'reporter' from mod_queue() q), 'la cola: la más antigua primero, sin decir quién denuncia');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.fails('select mod_queue()', 'no_moderador', 'quien no modera no ve la cola');
select pg_temp.ok((select my_friends()->'mod'->>'moderator' = 'false'), 'ni sale como moderador');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.fails(format('select mod_resolve(%s, %L, %L)', :rep_msg, 'zzz', 'acoso'), 'accion', 'acción que no existe');
select pg_temp.fails(format('select mod_resolve(%s, %L, %L)', :rep_msg, 'borrar', 'zzz'), 'motivo', 'motivo de moderación que no existe');
select pg_temp.fails(format('select mod_resolve(%s, %L, %L)', :rep_name, 'borrar', 'acoso'), 'accion', 'un nombre no se borra como un mensaje');
select mod_resolve(:rep_msg, 'borrar', 'acoso');
reset role;
select pg_temp.ok((select deleted_at is not null and body is null from messages where id = (select message_id from reports where id = :rep_msg)), 'borrar quita el mensaje');
select pg_temp.ok((select count(*) = 1 from moderation_log where action = 'borrar' and target = '00000000-0000-0000-0000-00000000000a' and reason = 'acoso'), 'la decisión queda apuntada');
select pg_temp.ok((select count(*) = 1 from notices where user_id = '00000000-0000-0000-0000-00000000000a' and kind = 'decision' and action = 'borrar'), 'el afectado recibe un aviso');
select pg_temp.ok((select count(*) = 1 from notices where user_id = '00000000-0000-0000-0000-00000000000b' and kind = 'report_done'), 'quien denunció sabe que se revisó');
set role authenticated;
select pg_temp.fails(format('select mod_resolve(%s, %L, %L)', :rep_msg, 'borrar', 'acoso'), 'no_existe', 'una denuncia se resuelve una vez');
select mod_resolve(:rep_name, 'suspender7', 'acoso');
reset role;
select pg_temp.ok((select suspended_until between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour' from profiles where id = '00000000-0000-0000-0000-00000000000a'), 'suspender 7 días');
set role authenticated;
select pg_temp.ok((select n->0->>'action' = 'suspender7' and n->0->>'until' is not null and jsonb_array_length(n) = 2
  from (select my_friends()->'notices' n) x), 'el aviso dice hasta cuándo');
select mod_lift('00000000-0000-0000-0000-00000000000a', 'revision');
reset role;
select pg_temp.ok((select suspended_until is null from profiles where id = '00000000-0000-0000-0000-00000000000a'), 'se puede levantar la suspensión');
select id as notice_a from notices where user_id = '00000000-0000-0000-0000-00000000000a' order by id limit 1 \gset
select id as notice_last from notices where user_id = '00000000-0000-0000-0000-00000000000a' order by id desc limit 1 \gset
set role authenticated;
select seen_notice(:notice_a);
select pg_temp.ok((select jsonb_array_length(my_friends()->'notices') = 2), 'un aviso visto deja de salir');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.fails(format('select seen_notice(%s)', :notice_last), 'no_existe', 'no se tocan los avisos de otro');
-- Como mucho 20 denuncias al día
reset role;
insert into reports (reporter, target, kind, reason, snapshot, status)
  select '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'name', 'spam', '{}', 'resolved' from generate_series(1, 18);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select send_message('00000000-0000-0000-0000-00000000000b', 'otra cosa');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.fails($q$select report_message((select max(id) from messages where to_id = auth.uid()), 'spam', null)$q$, 'muchas_denuncias', 'como mucho 20 denuncias al día');
set request.jwt.claims = '';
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
select pg_temp.ok((select count(*) = 0 from friendships) and (select count(*) = 0 from messages), 'y con ella sus amistades y sus mensajes');
select pg_temp.ok((select count(*) = 0 from reports) and (select count(*) = 0 from notices where user_id = '00000000-0000-0000-0000-00000000000b'), 'y sus denuncias y avisos');
-- Borrar la cuenta borra sus datos
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
select pg_temp.ok((select count(*) = 0 from user_games), 'al borrar la cuenta se borra su lista');
select pg_temp.ok((select count(*) = 0 from profiles), 'y su perfil');
select pg_temp.ok((select count(*) = 0 from moderation_log) and (select count(*) = 0 from moderators), 'y lo apuntado sobre ella');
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

-- ---------- Aviso por correo de denuncias nuevas (solo el número, nunca el contenido) ----------
delete from reports;
delete from moderators;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'mod@ejemplo.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'e2@ejemplo.test'), ('00000000-0000-0000-0000-0000000000e3', 'e3@ejemplo.test');
insert into moderators values ('00000000-0000-0000-0000-0000000000e1');
update report_mail set last_at = now() - interval '1 hour';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.fails($q$select report_mail_due()$q$, '42501', 'desde la web nadie pide el aviso de denuncias');
select pg_temp.fails($q$select report_mail_undo(now())$q$, '42501', 'desde la web nadie deshace el aviso');
select pg_temp.fails($q$select report_mail_wanted()$q$, '42501', 'desde la web nadie pregunta por el aviso');
select pg_temp.fails($q$select * from report_mail$q$, '42501', 'desde la web nadie lee cuándo fue el último aviso');
reset role;
set role service_role;
select pg_temp.ok(not report_mail_wanted() and report_mail_due() is null, 'sin denuncias nuevas no hay correo');
reset role;
insert into reports (reporter, target, kind, reason, snapshot, status, created_at) values
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e3', 'name', 'otro', '{}', 'pending', now() - interval '30 minutes'),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e2', 'name', 'otro', '{}', 'pending', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000e2', 'name', 'acoso', '{}', 'resolved', now() - interval '20 minutes');
set role service_role;
select pg_temp.ok(report_mail_wanted(), 'una denuncia nueva pide correo');
create temp table due as select report_mail_due() d;
select pg_temp.ok((select d->>'new' = '1' and d->>'pending' = '2' and d->'to' = '["mod@ejemplo.test"]' and d ? 'since'
                     and not d::text ~ 'otro|acoso' from due), 'el aviso cuenta las nuevas y las pendientes, va a moderación y no lleva el contenido');
select pg_temp.ok(not report_mail_wanted() and report_mail_due() is null, 'como mucho un correo cada 15 minutos');
select report_mail_undo((select (d->>'since')::timestamptz from due));
select pg_temp.ok(report_mail_wanted(), 'si el correo no sale, se vuelve a intentar');
reset role;
update report_mail set last_at = now() - interval '16 minutes';
set role service_role;
select pg_temp.ok(not report_mail_wanted(), 'las denuncias ya avisadas no vuelven a avisar');
reset role;

-- ---------- Descargar mis datos ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'f1@ejemplo.test'), ('00000000-0000-0000-0000-0000000000f2', 'f2@ejemplo.test'), ('00000000-0000-0000-0000-0000000000f3', 'f3@ejemplo.test');
update profiles set display_name = 'Fede' where id = '00000000-0000-0000-0000-0000000000f1';
update profiles set display_name = 'Gala' where id = '00000000-0000-0000-0000-0000000000f2';
update profiles set display_name = 'Hugo' where id = '00000000-0000-0000-0000-0000000000f3';
insert into user_games (user_id, game_id, fav) values ('00000000-0000-0000-0000-0000000000f1', 401, true);
insert into friendships (a, b) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2');
insert into messages (from_id, to_id, kind, body) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2', 'text', 'hola gala'), ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f1', 'text', 'hola fede'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f1', 'text', 'esto lo borré');
update messages set deleted_at = now() where body = 'esto lo borré';
insert into blocks values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f3'), ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000f1');
insert into reports (reporter, target, kind, reason, note, snapshot) values ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000f1', 'name', 'otro', 'nota de hugo', '{"name": "Fede"}');
insert into reports (reporter, target, kind, reason, snapshot) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f3', 'name', 'acoso', '{"name": "Hugo"}');
insert into notices (user_id, kind, action, reason) values ('00000000-0000-0000-0000-0000000000f1', 'decision', 'warn', 'spam');
set role anon;
select pg_temp.fails($q$select export_my_data()$q$, '42501', 'sin cuenta no se descarga nada');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
create temp table ex as select export_my_data() d;
reset role;
select pg_temp.ok((select d->'account'->>'email' = 'f1@ejemplo.test' and d->'account'->>'two_step' = 'false' and d ? 'generated_at' from ex), 'mis datos: el correo y si tengo verificación en dos pasos');
select pg_temp.ok((select d->'profile'->>'display_name' = 'Fede' and d->'profile' ? 'friend_code' and d->'profile' ? 'coins' from ex), 'mis datos: el perfil');
select pg_temp.ok((select jsonb_array_length(d->'lists') = 1 and d->'lists'->0->>'game_id' = '401' and d->'lists'->0->>'fav' = 'true' from ex), 'mis datos: las listas');
select pg_temp.ok((select jsonb_array_length(d->'friends') = 1 and d->'friends'->0->>'name' = 'Gala' from ex), 'mis datos: los amigos');
select pg_temp.ok((select jsonb_array_length(d->'messages') = 2
                     and exists (select 1 from jsonb_array_elements(d->'messages') m where m->>'body' = 'hola gala' and m->>'direction' = 'enviado')
                     and exists (select 1 from jsonb_array_elements(d->'messages') m where m->>'body' = 'hola fede' and m->>'direction' = 'recibido')
                     and not d::text ~ 'esto lo borré' from ex), 'mis datos: los mensajes, sin los que el otro borró');
select pg_temp.ok((select jsonb_array_length(d->'blocked') = 1 and d->'blocked'->0->>'name' = 'Hugo' from ex), 'mis datos: a quién he bloqueado (no quién me ha bloqueado)');
select pg_temp.ok((select jsonb_array_length(d->'reports_made') = 1 and d->'reports_made'->0->>'reason' = 'acoso' from ex), 'mis datos: mis denuncias');
select pg_temp.ok((select jsonb_array_length(d->'reports_about_me') = 1 and d->'reports_about_me'->0->>'reason' = 'otro' from ex), 'mis datos: las denuncias sobre mí');
select pg_temp.ok((select jsonb_array_length(d->'notices') = 1 from ex), 'mis datos: los avisos');
select pg_temp.ok((select not d::text ~ 'nota de hugo|f2@|f3@|00000000-0000-0000-0000-0000000000f2|00000000-0000-0000-0000-0000000000f3' from ex), 'mis datos: nada que delate a otros (quién denuncia, correos, identificadores)');

-- ---------- Errores de la web (los manda el navegador; los ve moderación) ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c7', 'c7@ejemplo.test'), ('00000000-0000-0000-0000-0000000000c8', 'c8@ejemplo.test');
insert into moderators values ('00000000-0000-0000-0000-0000000000c7') on conflict do nothing;
set role anon;
select log_client_error('/', 'TypeError: x is undefined (app.js:10)');
select log_client_error('/', 'TypeError: x is undefined (app.js:10)');
select log_client_error('/moderacion.html?token=secreto#abc', 'Fallo de ana@correo.test con 00000000-0000-0000-0000-0000000000c8, código 123456789 y clave eyJhbGciOiJIUzI1NiJ9abcdefghijklmnopqrstuvwxyz');
select log_client_error('/', repeat('a', 2000));
select log_client_error('/', '   ');
select log_client_error('https://otra.web/pagina', 'error raro');
select pg_temp.fails($q$select * from client_errors$q$, '42501', 'sin sesión nadie lee los errores');
reset role;
select pg_temp.ok((select count = 2 from client_errors where message = 'TypeError: x is undefined (app.js:10)' and page = '/'), 'el mismo error en la misma página se cuenta, no se repite');
select pg_temp.ok((select page = '/moderacion.html' from client_errors where message like 'Fallo de%'), 'de la página solo se guarda la ruta, sin lo que va detrás de ? o #');
select pg_temp.ok((select message !~ 'ana@correo|0000000000c8|123456789|eyJhbGci' from client_errors where message like 'Fallo de%'), 'el mensaje se guarda sin correos, identificadores, números largos ni claves');
select pg_temp.ok((select max(length(message)) <= 300 from client_errors), 'el mensaje se recorta');
select pg_temp.ok(not exists (select 1 from client_errors where btrim(message) = ''), 'un mensaje vacío no se guarda');
select pg_temp.ok(not exists (select 1 from client_errors where page !~ '^/'), 'una dirección de otra web no se guarda como página');
-- Tope diario de errores distintos (que nadie llene la tabla); los ya apuntados se siguen contando
insert into client_errors (page, message) select '/', 'relleno ' || g from generate_series(1, 300) g;
set role anon;
select log_client_error('/', 'uno más del día');
select log_client_error('/', 'TypeError: x is undefined (app.js:10)');
reset role;
select pg_temp.ok(not exists (select 1 from client_errors where message = 'uno más del día'), 'pasado el tope del día no se apuntan errores nuevos');
select pg_temp.ok((select count = 3 from client_errors where message = 'TypeError: x is undefined (app.js:10)'), 'pasado el tope se siguen contando los ya apuntados');
delete from client_errors where message like 'relleno %';
-- Solo moderación (con el segundo paso) los ve
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c8';
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.fails($q$select mod_errors()$q$, 'no_moderador', 'quien no modera no ve los errores');
select pg_temp.fails($q$select * from client_errors$q$, '42501', 'con sesión nadie lee la tabla de errores');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c7';
set request.jwt.claims = '{"aal":"aal1"}';
select pg_temp.fails($q$select mod_errors()$q$, 'no_moderador', 'sin el segundo paso no se ven los errores');
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.ok((select jsonb_array_length(mod_errors()) = 4), 'moderación ve los errores');
select pg_temp.ok((select mod_errors()->0 ? 'count' and mod_errors()->0 ? 'page' and mod_errors()->0 ? 'message' and mod_errors()->0 ? 'last_at'), 'cada error con su página, mensaje, veces y última vez');
reset role;
set request.jwt.claims = '';
set request.jwt.claim.sub = '';
update client_errors set day = current_date - 8, last_at = now() - interval '8 days' where message like 'Fallo de%';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c7';
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.ok((select jsonb_array_length(mod_errors()) = 3), 'moderación ve los de la última semana');
reset role;
set request.jwt.claims = '';
set request.jwt.claim.sub = '';
delete from moderators where user_id = '00000000-0000-0000-0000-0000000000c7';
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000c7', '00000000-0000-0000-0000-0000000000c8');

-- ---------- Limpieza diaria: lo viejo se borra aunque nadie use el chat ----------
insert into auth.users (id, email, created_at, last_sign_in_at) values
  ('00000000-0000-0000-0000-0000000000d2', 'd2@ejemplo.test', now() - interval '3 years', now() - interval '25 months'),   -- 2 años sin entrar: toca avisar
  ('00000000-0000-0000-0000-0000000000d3', 'd3@ejemplo.test', now() - interval '3 years', now() - interval '3 days'),      -- entra a menudo
  ('00000000-0000-0000-0000-0000000000d4', 'd4@ejemplo.test', now() - interval '3 years', now() - interval '26 months'),   -- avisada hace 31 días y no ha vuelto: se borra
  ('00000000-0000-0000-0000-0000000000d5', 'd5@ejemplo.test', now() - interval '3 years', now() - interval '5 days'),      -- avisada hace 31 días pero volvió: se queda
  ('00000000-0000-0000-0000-0000000000d6', 'd6@ejemplo.test', now() - interval '3 years', now() - interval '26 months'),   -- avisada hace 10 días: aún no
  ('00000000-0000-0000-0000-0000000000d7', 'd7@ejemplo.test', now() - interval '3 years', now() - interval '26 months'),   -- modera: nunca se borra sola
  ('00000000-0000-0000-0000-0000000000d8', 'd8@ejemplo.test', now() - interval '25 months', null);                          -- nunca entró después de crearla: toca avisar
update profiles set inactive_warned_at = now() - interval '31 days' where id in ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000d7');
update profiles set inactive_warned_at = now() - interval '10 days' where id = '00000000-0000-0000-0000-0000000000d6';
insert into moderators values ('00000000-0000-0000-0000-0000000000d7');
insert into messages (from_id, to_id, kind, body, created_at) values
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d5', 'text', 'mensaje viejo', now() - interval '13 months'), ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d5', 'text', 'mensaje nuevo', now() - interval '1 day');
insert into friend_code_tries (user_id, at) values ('00000000-0000-0000-0000-0000000000d3', now() - interval '2 days'), ('00000000-0000-0000-0000-0000000000d3', now() - interval '1 hour');
insert into client_errors (day, page, message) values (current_date - 31, '/', 'error viejo'), (current_date - 5, '/', 'error reciente');
insert into notices (user_id, kind, created_at) values ('00000000-0000-0000-0000-0000000000d3', 'report_done', now() - interval '13 months'), ('00000000-0000-0000-0000-0000000000d3', 'report_done', now() - interval '1 day');
insert into moderation_log (moderator, target, action, reason, created_at) values ('00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-0000000000d3', 'avisar', 'otro', now() - interval '13 months'), ('00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-0000000000d3', 'avisar', 'otro', now() - interval '1 day');
insert into reports (reporter, target, kind, reason, snapshot, status, created_at, resolved_at) values
  ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000d3', 'name', 'otro', '{}', 'resolved', now() - interval '14 months', now() - interval '13 months'),
  ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000d3', 'name', 'acoso', '{}', 'pending', now() - interval '13 months', null);
-- Desde la web nadie limpia ni pide los avisos
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.fails($q$select cleanup_old_data()$q$, '42501', 'desde la web nadie lanza la limpieza');
select pg_temp.fails($q$select inactive_mail_due()$q$, '42501', 'desde la web nadie pide los avisos de cuentas inactivas');
select pg_temp.fails($q$select inactive_mail_undo(array['00000000-0000-0000-0000-0000000000d2']::uuid[])$q$, '42501', 'desde la web nadie deshace esos avisos');
select pg_temp.fails($q$select inactive_mail_wanted()$q$, '42501', 'desde la web nadie pregunta por esos avisos');
reset role;
set request.jwt.claims = '';
set request.jwt.claim.sub = '';
set role service_role;
select pg_temp.ok(inactive_mail_wanted(), 'hay cuentas a las que avisar');
create temp table inact as select inactive_mail_due() d;
reset role;
select pg_temp.ok((select jsonb_array_length(d) = 2 from inact), 'se avisa a quien lleva 2 años sin entrar y aún no tiene aviso');
select pg_temp.ok((select d @> '[{"email": "d2@ejemplo.test"}]' and d @> '[{"email": "d8@ejemplo.test"}]' from inact), 'con su correo, para mandarle el aviso');
select pg_temp.ok((select (d->0) ? 'delete_on' from inact), 'con la fecha en que se borrará');
select pg_temp.ok((select count(*) = 2 from profiles where id in ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d8') and inactive_warned_at > now() - interval '1 minute'), 'queda apuntado que se ha avisado');
set role service_role;
select pg_temp.ok(not inactive_mail_wanted() and jsonb_array_length(inactive_mail_due()) = 0, 'no se avisa dos veces');
-- Si el correo no sale, se deshace para intentarlo otro día
select inactive_mail_undo(array['00000000-0000-0000-0000-0000000000d8']::uuid[]);
reset role;
select pg_temp.ok((select inactive_warned_at is null from profiles where id = '00000000-0000-0000-0000-0000000000d8'), 'si el aviso no sale, se deshace');
set role service_role;
create temp table limp as select cleanup_old_data() d;
reset role;
select pg_temp.ok(not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000d4'), 'la cuenta avisada hace 30 días que no ha vuelto se borra');
select pg_temp.ok((select count(*) = 4 from auth.users where id in ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-0000000000d2')), 'no se borra quien volvió, a quien se avisó hace poco, ni a quien modera');
select pg_temp.ok((select inactive_warned_at is null from profiles where id = '00000000-0000-0000-0000-0000000000d5'), 'quien volvió tras el aviso queda sin aviso');
select pg_temp.ok((select array_agg(body) = array['mensaje nuevo'] from messages where from_id = '00000000-0000-0000-0000-0000000000d3'), 'los mensajes de más de 12 meses se borran');
select pg_temp.ok((select count(*) = 1 from friend_code_tries where user_id = '00000000-0000-0000-0000-0000000000d3'), 'los intentos de código de más de un día se borran');
select pg_temp.ok((select array_agg(message) = array['error reciente'] from client_errors where message in ('error viejo', 'error reciente')), 'los errores de la web de más de 30 días se borran');
select pg_temp.ok((select count(*) = 1 from notices where user_id = '00000000-0000-0000-0000-0000000000d3'), 'los avisos de más de 12 meses se borran');
select pg_temp.ok((select count(*) = 1 from moderation_log where target = '00000000-0000-0000-0000-0000000000d3'), 'las decisiones de más de 12 meses se borran');
select pg_temp.ok((select array_agg(status) = array['pending'] from reports where target = '00000000-0000-0000-0000-0000000000d3'), 'las denuncias revisadas hace más de 12 meses se borran; las pendientes no');
select pg_temp.ok((select (d->>'accounts')::int = 1 and (d->>'messages')::int = 1 from limp), 'la limpieza dice cuánto ha borrado');
delete from moderators where user_id = '00000000-0000-0000-0000-0000000000d7';
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-0000000000d8');

-- ---------- Pausa automática del chat: 3 personas distintas denuncian a alguien en 24 horas ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b1', 'b1@ejemplo.test'), ('00000000-0000-0000-0000-0000000000b2', 'b2@ejemplo.test'), ('00000000-0000-0000-0000-0000000000b3', 'b3@ejemplo.test'),
  ('00000000-0000-0000-0000-0000000000b4', 'b4@ejemplo.test'), ('00000000-0000-0000-0000-0000000000b5', 'b5@ejemplo.test');
update profiles set rules_accepted_at = now() where id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');
insert into friendships (a, b) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');
-- b1 recibe denuncias: dos de la misma persona, una de hace 2 días y otra ya revisada no cuentan
insert into reports (reporter, target, kind, reason, snapshot, created_at) values
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'message', 'acoso', '{}', now() - interval '1 hour'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'message', 'acoso', '{}', now() - interval '30 minutes'),
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b1', 'message', 'acoso', '{}', now() - interval '2 days');
insert into reports (reporter, target, kind, reason, snapshot, status, resolved_at) values ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b1', 'name', 'otro', '{}', 'resolved', now());
select pg_temp.ok((select chat_hold_at is null from profiles where id = '00000000-0000-0000-0000-0000000000b1'), 'con menos de 3 personas en 24 horas el chat sigue');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.ok((select send_message('00000000-0000-0000-0000-0000000000b2', 'hola')->>'body' = 'hola'), 'y se puede escribir');
reset role;
insert into reports (reporter, target, kind, reason, snapshot) values ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b1', 'message', 'acoso', '{}');
select pg_temp.ok((select chat_hold_at is null from profiles where id = '00000000-0000-0000-0000-0000000000b1'), 'la que es de hace 2 días no cuenta para las 24 horas');
insert into reports (reporter, target, kind, reason, snapshot) values ('00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-0000000000b1', 'name', 'otro', '{}');
select pg_temp.ok((select chat_hold_at is not null from profiles where id = '00000000-0000-0000-0000-0000000000b1'), 'con 3 personas distintas en 24 horas el chat se pausa');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.fails($q$select send_message('00000000-0000-0000-0000-0000000000b2', 'hola')$q$, 'en_revision', 'con el chat en pausa no se envían mensajes');
select pg_temp.fails($q$select recommend_game('00000000-0000-0000-0000-0000000000b2', 119388)$q$, 'en_revision', 'ni se recomiendan juegos');
select pg_temp.ok((select (my_profile()->>'chat_held')::boolean), 'su perfil dice que el chat está en pausa (para avisar antes de escribir)');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.ok((select send_message('00000000-0000-0000-0000-0000000000b1', 'hola b1')->>'body' = 'hola b1'), 'a quien está en pausa sí le pueden escribir');
reset role;
-- Moderación lo ve en la cola
insert into moderators values ('00000000-0000-0000-0000-0000000000b5');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b5';
select pg_temp.ok((select bool_and((r->'target'->>'chat_held')::boolean) from jsonb_array_elements(mod_queue()) r where r->'target'->>'id' = '00000000-0000-0000-0000-0000000000b1'),
  'moderación ve que su chat está en pausa');
reset role;
-- Mientras quede alguna pendiente sigue en pausa; al revisar la última, se quita
create temp table pend as select id, reporter from reports where target = '00000000-0000-0000-0000-0000000000b1' and status = 'pending';
grant select on pend to authenticated;
set role authenticated;
select mod_resolve((select min(id) from pend where reporter = '00000000-0000-0000-0000-0000000000b2'), 'descartar', 'acoso');
reset role;
select pg_temp.ok((select chat_hold_at is not null from profiles where id = '00000000-0000-0000-0000-0000000000b1'), 'con denuncias pendientes sigue en pausa');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b5';
select mod_resolve(id, 'descartar', 'otro') from pend where id <> (select min(id) from pend where reporter = '00000000-0000-0000-0000-0000000000b2');
reset role;
select pg_temp.ok((select chat_hold_at is null from profiles where id = '00000000-0000-0000-0000-0000000000b1'), 'revisadas todas, el chat vuelve');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select send_message('00000000-0000-0000-0000-0000000000b2', 'ya puedo')->>'body' = 'ya puedo'), 'y se puede escribir otra vez');
select pg_temp.ok((select not (my_profile()->>'chat_held')::boolean), 'y su perfil ya no dice que esté en pausa');
-- «Visto»: mis mensajes dicen si el otro ya los ha leído; los suyos no lo dicen
select pg_temp.ok((select (r->>'read')::boolean = false from send_message('00000000-0000-0000-0000-0000000000b2', 'para leer') r), 'un mensaje recién enviado no está visto');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.ok((select not (m ? 'read') or m->>'read' is null from jsonb_array_elements(conversation('00000000-0000-0000-0000-0000000000b1', null)) m where m->>'body' = 'para leer'),
  'en los mensajes del otro no se dice si los he leído yo');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.ok((select (m->>'read')::boolean from jsonb_array_elements(conversation('00000000-0000-0000-0000-0000000000b2', null)) m where m->>'body' = 'para leer'),
  'cuando el otro abre el chat, mi mensaje sale como visto');
reset role;
-- Si quienes denuncian borran su cuenta y no queda nada pendiente, la pausa también se quita
insert into reports (reporter, target, kind, reason, snapshot) values
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b2', 'name', 'otro', '{}'), ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b2', 'name', 'otro', '{}'), ('00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-0000000000b2', 'name', 'otro', '{}');
select pg_temp.ok((select chat_hold_at is not null from profiles where id = '00000000-0000-0000-0000-0000000000b2'), 'otra pausa');
delete from moderators where user_id = '00000000-0000-0000-0000-0000000000b5';
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b5');
select pg_temp.ok((select chat_hold_at is null from profiles where id = '00000000-0000-0000-0000-0000000000b2'), 'sin denuncias pendientes no hay pausa');
set request.jwt.claims = '';
set request.jwt.claim.sub = '';
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');

-- ---------- Equipo de moderación: se añade y se quita desde la página de moderación ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a5', 'a5@ejemplo.test'), ('00000000-0000-0000-0000-0000000000a6', 'a6@ejemplo.test'), ('00000000-0000-0000-0000-0000000000a7', 'a7@ejemplo.test');
update profiles set friend_code = 'CK-55555555', display_name = 'Mod Uno' where id = '00000000-0000-0000-0000-0000000000a5';
update profiles set friend_code = 'CK-66666666', display_name = 'Nuevo' where id = '00000000-0000-0000-0000-0000000000a6';
update profiles set friend_code = 'CK-77777777' where id = '00000000-0000-0000-0000-0000000000a7';
insert into auth.mfa_factors (id, user_id, status) values ('00000000-0000-0000-0000-00000000f0a5', '00000000-0000-0000-0000-0000000000a5', 'verified');
delete from moderators;
insert into moderators values ('00000000-0000-0000-0000-0000000000a5');
-- Quien no modera no puede tocar el equipo
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.fails($q$select mod_list()$q$, 'no_moderador', 'quien no modera no ve el equipo');
select pg_temp.fails($q$select mod_add('CK-66666666')$q$, 'no_moderador', 'ni se hace moderador a sí mismo');
select pg_temp.fails($q$select mod_remove('00000000-0000-0000-0000-0000000000a5')$q$, 'no_moderador', 'ni quita a nadie');
-- Sin el segundo paso, tampoco quien modera
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
set request.jwt.claims = '{"aal":"aal1"}';
select pg_temp.fails($q$select mod_add('CK-66666666')$q$, 'no_moderador', 'sin el segundo paso no se toca el equipo');
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.ok((select jsonb_array_length(mod_list()) = 1 and (mod_list()->0->>'me')::boolean and (mod_list()->0->>'two_step')::boolean
                     and mod_list()->0->>'name' = 'Mod Uno' and mod_list()->0->>'code' = 'CK-55555555'), 'el equipo: yo, con mi nombre, código y si tengo el segundo paso');
select pg_temp.fails($q$select mod_add('CK-00000000')$q$, 'codigo', 'un código que no existe');
select pg_temp.fails($q$select mod_add('hola')$q$, 'codigo', 'algo que no es un código');
select pg_temp.fails($q$select mod_add('ck 5555 5555')$q$, 'ya_moderador', 'quien ya modera');
select mod_add('ck 6666-6666');
select pg_temp.ok((select jsonb_array_length(mod_list()) = 2), 'añadido por su código, escrito de cualquier forma');
select pg_temp.ok((select not (m->>'two_step')::boolean and not (m->>'me')::boolean from jsonb_array_elements(mod_list()) m where m->>'code' = 'CK-66666666'),
  'se ve que aún no tiene el segundo paso (no podrá moderar hasta activarlo)');
select pg_temp.fails($q$select mod_remove('00000000-0000-0000-0000-0000000000a5')$q$, 'eres_tu', 'nadie se quita a sí mismo (así nunca se queda sin moderación)');
select mod_remove('00000000-0000-0000-0000-0000000000a6');
select pg_temp.ok((select jsonb_array_length(mod_list()) = 1), 'quitado');
select pg_temp.fails($q$select mod_remove('00000000-0000-0000-0000-0000000000a6')$q$, 'no_existe', 'no se quita a quien no modera');
reset role;
-- Como mucho 10
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid, 'm' || g || '@ejemplo.test' from generate_series(1, 9) g;
insert into moderators select ('00000000-0000-0000-0000-0000000001' || lpad(g::text, 2, '0'))::uuid from generate_series(1, 9) g;
set role authenticated;
select pg_temp.fails($q$select mod_add('CK-77777777')$q$, 'muchos_moderadores', 'como mucho 10 personas moderan');
reset role;
delete from auth.users where id::text like '00000000-0000-0000-0000-0000000001%';
delete from moderators where user_id = '00000000-0000-0000-0000-0000000000a5';
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-0000000000a6', '00000000-0000-0000-0000-0000000000a7');
set request.jwt.claims = '';
set request.jwt.claim.sub = '';

-- Revisión de seguridad: qué funciones se pueden llamar desde la web
-- Sin sesión, solo las del buscador; y nadie puede llamar a mano las de los disparadores
select pg_temp.ok(coalesce((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
      and p.proname not in ('search_games', 'featured_games', 'norm', 'log_client_error')), '') = '',
  'sin sesión solo se llaman las funciones del buscador');
select pg_temp.ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype)
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'nadie llama a mano a las funciones de los disparadores');
-- El alta sigue creando el perfil aunque quien da de alta no pueda llamar a la función del disparador
do $$ begin if not exists (select from pg_roles where rolname = 'alta_prueba') then create role alta_prueba nologin; end if; end $$;
grant usage on schema auth to alta_prueba;
grant insert on auth.users to alta_prueba;
select pg_temp.ok(not has_function_privilege('alta_prueba', 'public.handle_new_user()', 'execute'), 'quien da de alta no llama a mano al disparador');
set role alta_prueba;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'alta@ejemplo.test');
reset role;
select pg_temp.ok(exists (select 1 from profiles where id = '00000000-0000-0000-0000-0000000000d1'), 'al darse de alta se crea el perfil');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000d1';
-- Con sesión, solo las que usa la web (o las reglas de acceso: mfa_ok, chat_visible). Una función nueva se añade aquí a conciencia.
select pg_temp.ok(coalesce((select string_agg(p.proname, ' ' order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')), '') =
  'accept_rules answer_friend_request block_user buy_item cancel_friend_request chat_visible claim_guest_coins conversation delete_message delete_my_account earn_coins export_my_data featured_games friend_profile log_client_error mark_read mfa_ok mod_add mod_errors mod_lift mod_list mod_queue mod_remove mod_resolve my_friends my_profile norm recommend_game remove_friend report_message report_name search_games seen_notice send_friend_request send_message unblock_user update_profile',
  'con sesión solo se llaman las funciones de la web');
-- Todas las tablas tienen clave primaria
select pg_temp.ok(coalesce((select string_agg(c.relname, ', ') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p')), '') = '', 'todas las tablas tienen clave primaria');
-- Cada clave ajena tiene un índice que empieza por ella (borrar una cuenta o un juego no recorre tablas enteras)
select pg_temp.ok(coalesce((select string_agg(k.conname, ', ') from pg_constraint k
    where k.contype = 'f' and k.connamespace = 'public'::regnamespace
      and not exists (select 1 from pg_index i where i.indrelid = k.conrelid
                      and (i.indkey::int2[])[0:cardinality(k.conkey) - 1] = k.conkey)), '') = '', 'cada clave ajena tiene su índice');

select 'todo bien' as resultado;
