-- Dónde va el importador de IGDB. Una sola fila; solo la usa el servidor (service_role).
create table public.import_state (
  id smallint primary key default 1 check (id = 1),
  after_id bigint not null default 0,  -- último id de IGDB guardado en esta pasada
  since bigint,                        -- solo juegos cambiados después (unix); vacío = todo el catálogo
  run_started bigint,                  -- cuándo empezó la pasada en curso (unix)
  finished_at timestamptz,             -- cuándo terminó la última pasada completa
  updated_at timestamptz not null default now()
);
insert into public.import_state (id) values (1);

alter table public.import_state enable row level security;  -- sin políticas: nadie de fuera
revoke all on public.import_state from anon, authenticated;
grant all on public.import_state to service_role;
