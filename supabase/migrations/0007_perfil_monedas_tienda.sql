-- Fase 2: perfil personalizable, monedas contadas por el servidor y tienda.
-- Desde aquí la web ya no puede escribir en profiles: solo estas funciones lo hacen,
-- y cada una comprueba la sesión y la verificación en dos pasos (mfa_ok, ver 0006),
-- porque una función security definer se salta las políticas de la tabla.

-- ---------- Tienda: piezas del avatar y fondos del perfil ----------
-- Precio 0 = gratis para todos. Lo de pago hay que comprarlo (user_items).
-- js/avatar.js dibuja estas mismas piezas; tests/avatar.test.mjs comprueba que coinciden.
create table public.shop_items (
  id text primary key,
  kind text not null check (kind in ('avatar', 'banner')),
  slot text check (slot in ('face', 'skin', 'eyes', 'mouth', 'hair', 'hairColor', 'extra', 'bg')),
  name text not null,
  price int not null check (price = 0 or price between 20 and 300),
  sort int not null,
  check ((kind = 'banner') = (slot is null))
);

insert into public.shop_items (id, kind, slot, name, price, sort) values
  -- Cara
  ('f-redonda', 'avatar', 'face', 'Redonda', 0, 1),
  ('f-ovalada', 'avatar', 'face', 'Ovalada', 0, 2),
  ('f-cuadrada', 'avatar', 'face', 'Cuadrada', 0, 3),
  ('f-gota', 'avatar', 'face', 'Gota', 0, 4),
  ('f-nube', 'avatar', 'face', 'Nube', 0, 5),
  ('f-estrella', 'avatar', 'face', 'Estrella', 120, 6),
  ('f-gato', 'avatar', 'face', 'Gato', 150, 7),
  -- Piel (siempre gratis)
  ('s-crema', 'avatar', 'skin', 'Crema', 0, 1),
  ('s-melocoton', 'avatar', 'skin', 'Melocotón', 0, 2),
  ('s-arena', 'avatar', 'skin', 'Arena', 0, 3),
  ('s-miel', 'avatar', 'skin', 'Miel', 0, 4),
  ('s-canela', 'avatar', 'skin', 'Canela', 0, 5),
  ('s-cacao', 'avatar', 'skin', 'Cacao', 0, 6),
  ('s-cafe', 'avatar', 'skin', 'Café', 0, 7),
  ('s-ebano', 'avatar', 'skin', 'Ébano', 0, 8),
  ('s-menta', 'avatar', 'skin', 'Menta', 0, 9),
  ('s-lila', 'avatar', 'skin', 'Lila', 0, 10),
  -- Ojos
  ('e-puntos', 'avatar', 'eyes', 'Puntos', 0, 1),
  ('e-ovalos', 'avatar', 'eyes', 'Óvalos', 0, 2),
  ('e-felices', 'avatar', 'eyes', 'Felices', 0, 3),
  ('e-guino', 'avatar', 'eyes', 'Guiño', 0, 4),
  ('e-grandes', 'avatar', 'eyes', 'Grandes', 0, 5),
  ('e-dormidos', 'avatar', 'eyes', 'Dormidos', 0, 6),
  ('e-estrellas', 'avatar', 'eyes', 'Estrellas', 60, 7),
  ('e-corazones', 'avatar', 'eyes', 'Corazones', 60, 8),
  ('e-espiral', 'avatar', 'eyes', 'Espiral', 80, 9),
  -- Boca
  ('m-sonrisa', 'avatar', 'mouth', 'Sonrisa', 0, 1),
  ('m-abierta', 'avatar', 'mouth', 'Abierta', 0, 2),
  ('m-lengua', 'avatar', 'mouth', 'Lengua', 0, 3),
  ('m-o', 'avatar', 'mouth', 'Sorpresa', 0, 4),
  ('m-recta', 'avatar', 'mouth', 'Seria', 0, 5),
  ('m-mueca', 'avatar', 'mouth', 'Mueca', 0, 6),
  ('m-colmillo', 'avatar', 'mouth', 'Colmillo', 40, 7),
  ('m-gato', 'avatar', 'mouth', 'Gatuna', 50, 8),
  ('m-dientes', 'avatar', 'mouth', 'Dientes', 70, 9),
  -- Pelo
  ('h-nada', 'avatar', 'hair', 'Sin pelo', 0, 1),
  ('h-corto', 'avatar', 'hair', 'Corto', 0, 2),
  ('h-pincho', 'avatar', 'hair', 'De punta', 0, 3),
  ('h-flequillo', 'avatar', 'hair', 'Flequillo', 0, 4),
  ('h-melena', 'avatar', 'hair', 'Melena', 0, 5),
  ('h-mono', 'avatar', 'hair', 'Moño', 0, 6),
  ('h-cresta', 'avatar', 'hair', 'Cresta', 90, 7),
  ('h-coletas', 'avatar', 'hair', 'Coletas', 100, 8),
  ('h-afro', 'avatar', 'hair', 'Afro', 110, 9),
  ('h-tupe', 'avatar', 'hair', 'Tupé', 120, 10),
  -- Color de pelo
  ('c-negro', 'avatar', 'hairColor', 'Negro', 0, 1),
  ('c-castano', 'avatar', 'hairColor', 'Castaño', 0, 2),
  ('c-rubio', 'avatar', 'hairColor', 'Rubio', 0, 3),
  ('c-pelirrojo', 'avatar', 'hairColor', 'Pelirrojo', 0, 4),
  ('c-gris', 'avatar', 'hairColor', 'Gris', 0, 5),
  ('c-azul', 'avatar', 'hairColor', 'Azul', 0, 6),
  ('c-rosa', 'avatar', 'hairColor', 'Rosa', 40, 7),
  ('c-verde', 'avatar', 'hairColor', 'Verde', 40, 8),
  ('c-morado', 'avatar', 'hairColor', 'Morado', 40, 9),
  ('c-dorado', 'avatar', 'hairColor', 'Dorado', 150, 10),
  -- Complemento
  ('x-nada', 'avatar', 'extra', 'Nada', 0, 1),
  ('x-pecas', 'avatar', 'extra', 'Pecas', 0, 2),
  ('x-coloretes', 'avatar', 'extra', 'Coloretes', 0, 3),
  ('x-tirita', 'avatar', 'extra', 'Tirita', 0, 4),
  ('x-lunar', 'avatar', 'extra', 'Lunar', 0, 5),
  ('x-gafas', 'avatar', 'extra', 'Gafas', 50, 6),
  ('x-gorra', 'avatar', 'extra', 'Gorra', 80, 7),
  ('x-orejas', 'avatar', 'extra', 'Orejas de oso', 100, 8),
  ('x-auriculares', 'avatar', 'extra', 'Auriculares', 120, 9),
  ('x-antena', 'avatar', 'extra', 'Antena', 140, 10),
  ('x-corona', 'avatar', 'extra', 'Corona', 300, 11),
  -- Fondo del avatar
  ('g-cian', 'avatar', 'bg', 'Cian', 0, 1),
  ('g-rojo', 'avatar', 'bg', 'Rojo', 0, 2),
  ('g-amarillo', 'avatar', 'bg', 'Amarillo', 0, 3),
  ('g-verde', 'avatar', 'bg', 'Verde', 0, 4),
  ('g-morado', 'avatar', 'bg', 'Morado', 0, 5),
  ('g-gris', 'avatar', 'bg', 'Gris', 0, 6),
  ('g-rayas', 'avatar', 'bg', 'Rayas', 60, 7),
  ('g-lunares', 'avatar', 'bg', 'Lunares', 60, 8),
  ('g-cuadros', 'avatar', 'bg', 'Cuadros', 80, 9),
  ('g-estrellas', 'avatar', 'bg', 'Estrellas', 90, 10),
  -- Banner del perfil
  ('b-cielo', 'banner', null, 'Cielo', 0, 1),
  ('b-atardecer', 'banner', null, 'Atardecer', 0, 2),
  ('b-menta', 'banner', null, 'Menta', 0, 3),
  ('b-noche', 'banner', null, 'Noche', 0, 4),
  ('b-cuadricula', 'banner', null, 'Cuadrícula', 40, 5),
  ('b-ondas', 'banner', null, 'Ondas', 60, 6),
  ('b-confeti', 'banner', null, 'Confeti', 90, 7),
  ('b-estrellas', 'banner', null, 'Estrellas', 120, 8),
  ('b-montanas', 'banner', null, 'Montañas', 150, 9),
  ('b-arcoiris', 'banner', null, 'Arcoíris', 200, 10),
  ('b-pixel', 'banner', null, 'Píxeles', 250, 11);

create table public.user_items (
  user_id uuid not null references auth.users on delete cascade,
  item_id text not null references public.shop_items,
  bought_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

-- Palabras prohibidas en los nombres, ya normalizadas (ver norm_name). Solo las lee el servidor.
-- js/names.js lleva la misma lista para avisar al momento; tests/names.test.mjs comprueba que coinciden.
-- Se evitan las que salen dentro de nombres normales (p. ej. «marica» en Maricarmen, «verga» en Vergara).
create table public.banned_words (word text primary key);
insert into public.banned_words (word) values
  ('puta'), ('puto'), ('mierda'), ('cabron'), ('gilipolas'), ('pendejo'), ('pendeja'), ('maricon'),
  ('joder'), ('folar'), ('culero'), ('culiao'), ('imbecil'), ('idiota'), ('estupido'), ('estupida'),
  ('subnormal'), ('retrasado'), ('mongolo'), ('panocha'), ('chingada'), ('chingar'), ('mamon'),
  ('mamada'), ('ojete'), ('cipote'), ('gonorea'), ('malparido'), ('mamaguevo'), ('chupamela'),
  ('violar'), ('violacion'), ('pedofilo'), ('pederasta'), ('hitler'), ('porno'),
  ('fuck'), ('shit'), ('bitch'), ('cunt'), ('niger'), ('niga'), ('fagot'), ('whore'), ('slut'),
  ('ashole'), ('bastard'), ('retard'), ('wanker'), ('pusy'), ('twat');

-- ---------- Permisos de las tablas nuevas ----------
-- Supabase da permisos a anon y authenticated en cada tabla nueva: se quitan y se da solo lo justo.
revoke all on public.shop_items, public.user_items, public.banned_words from anon, authenticated;
grant select on public.shop_items to anon, authenticated;
grant select on public.user_items to authenticated;
alter table public.shop_items enable row level security;
alter table public.user_items enable row level security;
alter table public.banned_words enable row level security;
create policy "todos leen" on public.shop_items for select using (true);
create policy "leo mis compras" on public.user_items for select to authenticated using (user_id = (select auth.uid()));
create policy "segundo paso" on public.user_items as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));

-- ---------- Ayudantes ----------
-- Minúsculas, sin tildes, 1→i 0→o 4→a 3→e 5→s @→a, sin espacios ni _ ni -, sin letras repetidas
create or replace function public.norm_name(p text) returns text
language sql immutable set search_path = '' as
$$
  select regexp_replace(
    replace(replace(replace(
      translate(lower(coalesce(p, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç10435@', 'aaaaaeeeeiiiiooooouuuuncioaesa'),
    ' ', ''), '_', ''), '-', ''),
    '(.)\1+', '\1', 'g')
$$;

create or replace function public.name_ok(p text) returns boolean
language sql stable security definer set search_path = '' as
$$ select not exists (select 1 from public.banned_words w where strpos(public.norm_name(p), w.word) > 0) $$;

create or replace function public.owns(uid uuid, item text) returns boolean
language sql stable security definer set search_path = '' as
$$
  select exists (select 1 from public.shop_items s where s.id = item and s.price = 0)
      or exists (select 1 from public.user_items u where u.user_id = uid and u.item_id = item)
$$;

-- CK- y 8 cifras al azar, sin repetir
create or replace function public.new_friend_code() returns text
language plpgsql volatile security definer set search_path = '' as
$$
declare c text;
begin
  loop
    c := 'CK-' || lpad(floor(random() * 100000000)::bigint::text, 8, '0');
    exit when not exists (select 1 from public.profiles where friend_code = c);
  end loop;
  return c;
end $$;

revoke all on function public.norm_name(text), public.name_ok(text), public.owns(uuid, text), public.new_friend_code()
  from public, anon, authenticated;

-- ---------- Perfil ----------
alter table public.profiles
  add column display_name text,
  add column avatar jsonb not null default '{}'::jsonb,
  add column banner text not null default 'b-cielo' references public.shop_items,
  add column showcase int[] not null default '{}' check (cardinality(showcase) <= 3),
  add column friend_code text,
  add column coins_day date,
  add column coins_today int not null default 0,
  add column earn_from timestamptz,      -- origen del «depósito» de monedas: se llena a 1 por segundo
  add column guest_claimed boolean not null default false;

update public.profiles set friend_code = public.new_friend_code() where friend_code is null;
alter table public.profiles
  alter column friend_code set default public.new_friend_code(),
  alter column friend_code set not null,
  add constraint profiles_friend_code_key unique (friend_code);

-- Las cuentas que ya había juntaron sus monedas del aparato en la fase 1: no se traen otra vez.
-- Y como hasta ahora las contaba la web, se dejan en 500 como mucho.
update public.profiles set coins = least(coins, 500), guest_claimed = true;

-- La web ya no escribe en profiles directamente
drop policy if exists "cambio mi perfil" on public.profiles;
revoke update on public.profiles from authenticated;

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
    'items', coalesce((select jsonb_agg(u.item_id order by u.item_id) from public.user_items u where u.user_id = uid), '[]'::jsonb));
end $$;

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

create or replace function public.buy_item(p_item text) returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); price int; have int;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  -- Bloquea la fila: dos compras a la vez no pueden gastar las mismas monedas
  select coins into have from public.profiles where id = uid for update;
  select s.price into price from public.shop_items s where s.id = p_item;
  if not found then raise exception 'no_existe'; end if;
  if price = 0 then raise exception 'gratis'; end if;
  if exists (select 1 from public.user_items u where u.user_id = uid and u.item_id = p_item) then raise exception 'ya_es_tuyo'; end if;
  if have < price then raise exception 'sin_monedas'; end if;
  update public.profiles set coins = coins - price where id = uid;
  insert into public.user_items (user_id, item_id) values (uid, p_item);
  return jsonb_build_object('coins', have - price,
    'items', (select jsonb_agg(u.item_id order by u.item_id) from public.user_items u where u.user_id = uid));
end $$;

-- La web manda cuántos iconos se han tocado. Cuentan como mucho 1 por segundo
-- (hasta 60 guardados) y 300 al día; lo que sobra se ignora sin avisar.
create or replace function public.earn_coins(p_taps int) returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); r public.profiles; today int; bank int; granted int;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  select * into r from public.profiles where id = uid for update;
  today := case when r.coins_day = current_date then r.coins_today else 0 end;
  bank := least(60, floor(extract(epoch from now() - coalesce(r.earn_from, now() - interval '60 seconds'))))::int;
  granted := greatest(0, least(coalesce(p_taps, 0), bank, 300 - today));
  update public.profiles
     set coins = coins + granted, coins_today = today + granted, coins_day = current_date,
         earn_from = now() - make_interval(secs => bank - granted)
   where id = uid;
  return jsonb_build_object('coins', r.coins + granted, 'granted', granted, 'left', 300 - today - granted);
end $$;

-- Monedas ganadas sin cuenta: se traen hasta 100, una sola vez por cuenta
create or replace function public.claim_guest_coins(p_n int) returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare uid uuid := auth.uid(); r public.profiles; n int := 0;
begin
  if uid is null then raise exception 'sin_sesion'; end if;
  if not public.mfa_ok() then raise exception 'aal2'; end if;
  select * into r from public.profiles where id = uid for update;
  if not r.guest_claimed then
    n := least(greatest(coalesce(p_n, 0), 0), 100);
    update public.profiles set coins = coins + n, guest_claimed = true where id = uid;
  end if;
  return jsonb_build_object('coins', r.coins + n, 'claimed', n);
end $$;

revoke all on function public.my_profile(), public.update_profile(text, jsonb, text, int[]), public.buy_item(text),
  public.earn_coins(int), public.claim_guest_coins(int) from public, anon;
grant execute on function public.my_profile(), public.update_profile(text, jsonb, text, int[]), public.buy_item(text),
  public.earn_coins(int), public.claim_guest_coins(int) to authenticated;
