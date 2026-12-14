-- Supabase rechaza UPDATE sin WHERE cuando la consulta llega por la API (pg-safeupdate).
-- report_mail tiene una sola fila (id = true): se nombra para que el aviso de denuncias funcione.

create or replace function public.report_mail_due() returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare m public.report_mail; n int;
begin
  select * into m from public.report_mail where id for update;
  if m.last_at > now() - interval '15 minutes' then return null; end if;
  select count(*) into n from public.reports r where r.status = 'pending' and r.created_at > m.last_at;
  if n = 0 then return null; end if;
  update public.report_mail set last_at = now() where id;
  return jsonb_build_object(
    'new', n,
    'pending', (select count(*) from public.reports r where r.status = 'pending'),
    'to', coalesce((select jsonb_agg(u.email order by u.email) from public.moderators x
                    join auth.users u on u.id = x.user_id where u.email is not null), '[]'::jsonb),
    'since', m.last_at);
end $$;

create or replace function public.report_mail_undo(p_since timestamptz) returns void
language sql volatile security definer set search_path = '' as
$$
  update public.report_mail set last_at = least(last_at, p_since) where id
$$;
