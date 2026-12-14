-- El chat tampoco deja pasar redes sociales ni usuarios de otras apps (@nombre, nombre#1234,
-- «mi insta», «d i s c o r d», «1nsta»), ni teléfonos escritos con letras («seis cinco cuatro…»).
-- Las mismas reglas que chatProblem en js/chat.js; tests/chat-cases.json se prueba en los dos sitios.

-- ¿Nombra una red o app? Palabra a palabra (no «instalar» ni «discordia»), dos palabras juntas
-- («tik tok») o letras sueltas seguidas, aunque cambie letras por números.
-- Los nombres van sin letras repetidas, como quedan tras normalizar. «snap» solo no: hay un juego que se llama así.
create or replace function public.names_app(plain text) returns boolean
language plpgsql immutable set search_path = '' as
$$
declare
  apps text[] := array['instagram', 'insta', 'ig', 'tiktok', 'discord', 'whatsap', 'wasap', 'guasap', 'wsp', 'wpp', 'telegram',
                       'snapchat', 'kik', 'skype', 'facebok', 'fb', 'mesenger', 'twiter'];
  toks text[];
  run text := '';
  i int;
begin
  select coalesce(array_agg(m[1] order by n), '{}') into toks
    from regexp_matches(translate(plain, '013457@$', 'oieastas'), '([a-z]+)', 'g') with ordinality as x(m, n);
  for i in 1 .. cardinality(toks) loop
    if regexp_replace(toks[i], '(.)\1+', '\1', 'g') = any(apps) then return true; end if;
    if i < cardinality(toks) and regexp_replace(toks[i] || toks[i + 1], '(.)\1+', '\1', 'g') = any(apps) then return true; end if;
    if length(toks[i]) = 1 then
      run := run || toks[i];
    else
      if length(run) >= 3 and exists (select 1 from unnest(apps) a
                                      where length(a) >= 4 and strpos(regexp_replace(run, '(.)\1+', '\1', 'g'), a) > 0) then
        return true;
      end if;
      run := '';
    end if;
  end loop;
  return length(run) >= 3 and exists (select 1 from unnest(apps) a
                                      where length(a) >= 4 and strpos(regexp_replace(run, '(.)\1+', '\1', 'g'), a) > 0);
end $$;

create or replace function public.chat_problem(t text) returns text
language plpgsql immutable set search_path = '' as
$$
declare
  s text := public.clean_text(t);
  l text := lower(s);
  dots text;
  plain text;
  nums text;
  w text;
  digits text[] := array['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
begin
  if s = '' then return 'vacio'; end if;
  if char_length(s) > 500 then return 'largo'; end if;
  if l ~ '[^\s@]+\s*@\s*[^\s@]+\s*\.\s*[a-z]{2,}' then return 'correo'; end if;
  -- «algo . com» y «w w w» cuentan como enlace; «ayer. Es» (punto pegado y espacio detrás) no
  dots := regexp_replace(regexp_replace(l, '\s+\.\s*', '.', 'g'), 'w\s+w\s+w\.', 'www.', 'g');
  if dots ~ ('https?://|www\.|(^|[^a-z0-9À-ɏ_-])[a-z0-9-]+\.(com|es|net|org|gg|io|me|tv|ly|co|xyz|app|link|info|eu|uk|de|fr|it|ru|be|ch|us|cat|gal|eus)($|[^a-z0-9À-ɏ_-])') then
    return 'enlace';
  end if;
  plain := translate(l, 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc');
  -- Cifras escritas con letras («seis cinco…») cuentan como cifras
  nums := plain;
  for i in 1 .. 10 loop
    w := digits[i];
    nums := regexp_replace(nums, '(^|[^a-z0-9_])' || w || '(?=$|[^a-z0-9_])', '\1' || (i - 1)::text, 'g');
  end loop;
  -- 7 cifras o más, aunque vayan separadas por espacios, puntos, guiones o paréntesis
  if regexp_replace(nums, '([0-9])[\s.\-–—()+/]+(?=[0-9])', '\1', 'g') ~ '[0-9]{7,}' then return 'telefono'; end if;
  -- @usuario, usuario#1234 o el nombre de una red
  if l ~ '(^|[^a-z0-9_])@\s*[a-z0-9_.]{3,}' or l ~ '[a-z0-9_.]{2,}#[0-9]{4}' or public.names_app(plain) then
    return 'redes';
  end if;
  return null;
end $$;

revoke all on function public.names_app(text), public.chat_problem(text) from public, anon, authenticated;
