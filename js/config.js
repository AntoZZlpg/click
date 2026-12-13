// Conexión con Supabase. Esta clave es pública a propósito («publishable»):
// solo deja hacer lo que permiten los permisos por fila de la base de datos.
export const SUPABASE_URL = 'https://vipfeptoammnbrvytrdu.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_HSR50xHdkHImn0Dip1csrA_o3n79Vco';
// Dirección principal de la web: la única que Turnstile tiene permitida para entrar
export const SITE_HOST = 'click-psi-eight.vercel.app';
// Antibots de Cloudflare Turnstile: clave pública del sitio. Vacía = sin antibots.
export const TURNSTILE_SITE_KEY = '0x4AAAAAAGque-rrlJE3A4ob';
