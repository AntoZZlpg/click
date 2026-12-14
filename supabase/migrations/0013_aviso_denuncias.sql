-- Aviso por correo a moderación cuando llegan denuncias nuevas: solo cuántas hay, nunca su contenido.
-- pg_cron pregunta cada 5 minutos con report_mail_wanted() y, si toca, llama a la función avisar-denuncias,
-- que pide los datos con report_mail_due() y manda el correo con Brevo. Como mucho un correo cada 15 minutos.

create table public.report_mail (
  id boolean primary key default true check (id),   -- una sola fila
  last_at timestamptz not null default now()
);
insert into public.report_mail default values;
alter table public.report_mail enable row level security;
revoke all on public.report_mail from anon, authenticated;
grant all on public.report_mail to service_role;

create or replace function public.report_mail_wanted() returns boolean
language sql stable security definer set search_path = '' as
$$
  select m.last_at <= now() - interval '15 minutes'
     and exists (select 1 from public.reports r where r.status = 'pending' and r.created_at > m.last_at)
  from public.report_mail m
$$;

-- Si toca avisar, apunta la hora (para no repetir) y da el número de denuncias y a quién escribir.
-- «since» es la hora anterior, por si el correo no sale y hay que deshacerlo.
create or replace function public.report_mail_due() returns jsonb
language plpgsql volatile security definer set search_path = '' as
$$
declare m public.report_mail; n int;
begin
  select * into m from public.report_mail for update;
  if m.last_at > now() - interval '15 minutes' then return null; end if;
  select count(*) into n from public.reports r where r.status = 'pending' and r.created_at > m.last_at;
  if n = 0 then return null; end if;
  update public.report_mail set last_at = now();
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
  update public.report_mail set last_at = least(last_at, p_since)
$$;

revoke all on function public.report_mail_wanted(), public.report_mail_due(), public.report_mail_undo(timestamptz)
  from public, anon, authenticated;
grant execute on function public.report_mail_wanted(), public.report_mail_due(), public.report_mail_undo(timestamptz)
  to service_role;
