#!/usr/bin/env bash
# Copia de seguridad de la base de datos (esquemas public y auth: estructura y datos), cifrada con AES-256.
# Uso: DB_URL=... BACKUP_PASSPHRASE=... scripts/backup.sh salida.dump.gpg
# PG_DUMP permite usar otro pg_dump (en GitHub, uno de la misma versión que Supabase).
# Para recuperarla: gpg -d salida.dump.gpg > copia.dump  y luego  pg_restore (ver supabase/README.md).
set -euo pipefail
out="${1:?Uso: backup.sh salida.dump.gpg}"
[ -n "${DB_URL:-}" ] || { echo 'Falta DB_URL' >&2; exit 1; }
[ -n "${BACKUP_PASSPHRASE:-}" ] || { echo 'Falta BACKUP_PASSPHRASE' >&2; exit 1; }
trap 'rm -f "$out"' ERR
# shellcheck disable=SC2086  # PG_DUMP puede ser una orden con argumentos (docker run …)
${PG_DUMP:-pg_dump} --format=custom --schema=public --schema=auth "$DB_URL" \
  | gpg --batch --yes --quiet --symmetric --cipher-algo AES256 --pinentry-mode loopback \
        --passphrase-fd 3 --output "$out" 3<<<"$BACKUP_PASSPHRASE"
