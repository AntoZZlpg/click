# Base de datos de CLICK!

- `migrations/`: tablas, permisos (RLS) y búsqueda. Se aplican en orden.
- `functions/import-igdb/`: trae de IGDB todo el catálogo de Switch y Switch 2.
  - `transform.js` convierte un juego de IGDB en filas nuestras (sin DLC ni packs).
  - `run.js` va página a página y apunta en `import_state` dónde va.
  - `index.ts` es la función de Supabase. Se vuelve a llamar sola hasta terminar.

## Secretos (Supabase → Edge Functions → Secrets)
- `TWITCH_CLIENT_ID` y `TWITCH_CLIENT_SECRET`: de la app creada en dev.twitch.tv.
- `IMPORT_SECRET`: contraseña aleatoria; la misma va en Vault como `import_secret` para pg_cron.

## Primera importación y actualización semanal
Primera vez: `POST /functions/v1/import-igdb` con `{"full": true}` y la clave service_role.
Después, cada lunes, solo lo que haya cambiado (pg_cron + pg_net, con la clave guardada en Vault):

```sql
select cron.schedule('importar-igdb', '17 4 * * 1', $$
  select net.http_post(
    url := 'https://<proyecto>.supabase.co/functions/v1/import-igdb',
    headers := jsonb_build_object('x-import-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'import_secret')),
    body := '{}'::jsonb)
$$);
```

## Aviso de denuncias por correo (`functions/avisar-denuncias/`)
Cada 5 minutos pg_cron mira `report_mail_wanted()` y, solo si hay denuncias nuevas y hace 15 minutos o más
del último correo, llama a la función. Esta manda a quien está en `moderators` cuántas hay (nunca el contenido).
- `BREVO_API_KEY`: clave de API de Brevo (Brevo → SMTP & API → API keys). La pone el dueño en Secrets.
- `MAIL_FROM`: el mismo remitente verificado que usan los correos de acceso.
- `NOTIFY_SECRET`: contraseña aleatoria; la misma va en Vault como `notify_secret` para pg_cron.

```sql
select cron.schedule('avisar-denuncias', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://<proyecto>.supabase.co/functions/v1/avisar-denuncias',
    headers := jsonb_build_object('x-notify-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret')),
    body := '{}'::jsonb)
  where public.report_mail_wanted()
$$);
```

## Limpieza diaria y cuentas inactivas (`functions/avisar-inactivas/`)
Cada día a las 3:41 (UTC) `cleanup_old_data()` borra lo caducado: mensajes, avisos, decisiones y denuncias revisadas de más de 12 meses,
intentos de código de más de un día y errores de la web de más de 30 días. También borra las cuentas avisadas hace más de 30 días
que no han vuelto a entrar (nunca las de `moderators`).
A las 3:51, si `inactive_mail_wanted()` dice que hay cuentas con 2 años sin entrar, pg_cron llama a la función, que avisa
a cada una por correo (como mucho 50 al día; si un correo no sale, se deshace su aviso y se intenta otro día).
Usa los mismos secretos que el aviso de denuncias.

```sql
select cron.schedule('limpieza-diaria', '41 3 * * *', $$ select public.cleanup_old_data() $$);
select cron.schedule('avisar-inactivas', '51 3 * * *', $$
  select net.http_post(
    url := 'https://<proyecto>.supabase.co/functions/v1/avisar-inactivas',
    headers := jsonb_build_object('x-notify-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret'), 'Content-Type', 'application/json'),
    body := '{}'::jsonb, timeout_milliseconds := 30000)
  where public.inactive_mail_wanted()
$$);
```

## Copia de seguridad semanal (`.github/workflows/copia-seguridad.yml`)
Desactivada por ahora: solo se lanza a mano (para que sea cada domingo, ver el comentario del archivo). GitHub hace `scripts/backup.sh`: estructura y datos de `public` y `auth`, cifrados con AES-256.
Queda 90 días en Actions → «Copia de seguridad» → la ejecución → Artifacts. También se puede lanzar a mano (Run workflow).
Secretos de GitHub: `SUPABASE_DB_URL` (Supabase → Connect → Session pooler) y `BACKUP_PASSPHRASE`.

Recuperar:
```sh
gpg -d click-AAAA-MM-DD.dump.gpg > copia.dump        # pide la contraseña
pg_restore --list copia.dump                         # ver qué hay dentro
# En un proyecto nuevo: aplicar migrations/ y después solo los datos
pg_restore --data-only --no-owner -d "<cadena de conexión>" copia.dump
```

## Pruebas
`npm test` aplica las migraciones en un Postgres local (si lo hay) y comprueba los permisos.

## Revisión de seguridad (avisos del panel)

Lo que el panel de Supabase sigue avisando es a propósito:

- **Funciones `security definer` que puede llamar `authenticated`**: son las de la web. La lista exacta está en `tests/db/checks.sql` («con sesión solo se llaman las funciones de la web»); una función nueva se añade ahí a conciencia.
- **Tablas con RLS y sin reglas**: solo se tocan desde esas funciones; desde la web no se leen ni se escriben.
- **Vista `catalog` visible sin sesión**: es el catálogo público.
- **Contraseñas filtradas**: no aplica, se entra con un código por correo.
- **Índices sin usar**: la web tiene poco tráfico; se dejan.
