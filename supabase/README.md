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

## Pruebas
`npm test` aplica las migraciones en un Postgres local (si lo hay) y comprueba los permisos.
