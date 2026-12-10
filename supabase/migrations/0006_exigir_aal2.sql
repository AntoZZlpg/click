-- Verificación en dos pasos: quien la tiene activada (un factor verificado) solo ve y
-- cambia sus datos con una sesión que ha pasado los dos pasos (aal2). Sin esto, bastaría
-- el código del correo para leer sus listas aunque la web pidiera el de la app.
create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as
$$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f
                     where f.user_id = (select auth.uid()) and f.status::text = 'verified')
$$;
revoke all on function public.mfa_ok() from public;
grant execute on function public.mfa_ok() to authenticated;

create policy "segundo paso" on public.profiles as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
create policy "segundo paso" on public.user_games as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
