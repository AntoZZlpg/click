-- Limpieza diaria: lo viejo se borra cada día aunque nadie use el chat ni modere
-- (antes solo se borraba al enviar un mensaje o resolver una denuncia).
-- Y las cuentas que llevan 2 años sin entrar: se avisa por correo (función avisar-inactivas)
-- y, si en 30 días no entran, se borran con todo lo suyo.

alter table public.profiles add column if not exists inactive_warned_at timestamptz;

-- Última vez que entró (o cuándo se creó la cuenta, si nunca ha vuelto a entrar)
create or replace function public.last_seen(u auth.users) returns timestamptz
language sql stable set search_path = '' as
$$ select coalesce(u.last_sign_in_at, u.created_at) $$;
revoke all on function public.last_seen(auth.users) from public, anon, authenticated;

-- ¿Hay cuentas a las que avisar? (para no despertar la función de correo sin motivo)
create or replace function public.inactive_mail_wanted() returns boolean
language sql stable security definer set search_path = '' as
$$
  select exists (select 1 from auth.users u join public.profiles p on p.id = u.id
                 where public.last_seen(u) < now() - interval '2 years'
                   and (p.inactive_warned_at is null or p.inactive_warned_at < public.last_seen(u)))
$$;

-- Las cuentas a las que toca avisar (como mucho 50 por día), apuntando que ya se les ha avisado
create or replace function public.inactive_mail_due() returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare out jsonb;
begin
  with due as (
    select p.id, u.email from auth.users u join public.profiles p on p.id = u.id
    where public.last_seen(u) < now() - interval '2 years'
      and (p.inactive_warned_at is null or p.inactive_warned_at < public.last_seen(u))
      and u.email is not null
    order by public.last_seen(u)
    limit 50
    for update of p skip locked),
  marked as (
    update public.profiles p set inactive_warned_at = now() from due where p.id = due.id
    returning p.id)
  select coalesce(jsonb_agg(jsonb_build_object('id', due.id, 'email', due.email,
                                               'delete_on', (current_date + 31)::text)), '[]'::jsonb)
    into out
  from due join marked using (id);
  return out;
end
$$;

-- Si el correo no ha salido, se deshace el aviso para intentarlo otro día
create or replace function public.inactive_mail_undo(p_ids uuid[]) returns void
language sql volatile security definer set search_path = '' as
$$ update public.profiles p set inactive_warned_at = null where p.id = any (p_ids) $$;

-- La limpieza de cada día. Devuelve cuánto ha borrado de cada cosa.
create or replace function public.cleanup_old_data() returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare n_accounts int; n_messages int; n_tries int; n_errors int; n_notices int; n_log int; n_reports int;
begin
  -- Quien volvió a entrar después del aviso ya no está avisado
  update public.profiles p set inactive_warned_at = null
    from auth.users u where u.id = p.id and p.inactive_warned_at is not null and public.last_seen(u) > p.inactive_warned_at;
  -- Avisadas hace más de 30 días que no han vuelto (nunca quien modera)
  delete from auth.users u using public.profiles p
    where p.id = u.id and p.inactive_warned_at < now() - interval '30 days'
      and public.last_seen(u) < p.inactive_warned_at
      and not exists (select 1 from public.moderators m where m.user_id = u.id);
  get diagnostics n_accounts = row_count;
  delete from public.messages x where x.created_at < now() - interval '12 months';
  get diagnostics n_messages = row_count;
  delete from public.friend_code_tries t where t.at < now() - interval '1 day';
  get diagnostics n_tries = row_count;
  delete from public.client_errors e where e.day < current_date - 30;
  get diagnostics n_errors = row_count;
  delete from public.notices n where n.created_at < now() - interval '12 months';
  get diagnostics n_notices = row_count;
  delete from public.moderation_log l where l.created_at < now() - interval '12 months';
  get diagnostics n_log = row_count;
  delete from public.reports x where x.status = 'resolved' and x.resolved_at < now() - interval '12 months';
  get diagnostics n_reports = row_count;
  return jsonb_build_object('accounts', n_accounts, 'messages', n_messages, 'code_tries', n_tries, 'errors', n_errors,
                            'notices', n_notices, 'decisions', n_log, 'reports', n_reports);
end
$$;

revoke all on function public.inactive_mail_wanted(), public.inactive_mail_due(), public.inactive_mail_undo(uuid[]),
  public.cleanup_old_data() from public, anon, authenticated;
grant execute on function public.inactive_mail_wanted(), public.inactive_mail_due(), public.inactive_mail_undo(uuid[]),
  public.cleanup_old_data() to service_role;
