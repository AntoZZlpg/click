// ¿Hay una versión nueva de supabase-js? La web usa una copia fija en vendor/ (sin compilar nada),
// así que nadie se entera solo de las actualizaciones. Lo lanza .github/workflows/version-supabase.yml
// cada mes: si hay una nueva, deja el título y el texto de una incidencia para que GitHub la abra.
//   node scripts/version-supabase.mjs
import { readdirSync, appendFileSync } from 'node:fs';

const parse = v => (/^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : null);

/** ¿«a» es una versión estable posterior a «b»? */
export function isNewer(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export function vendoredVersion(files) {
  for (const f of files) {
    const m = /^supabase-(\d+\.\d+\.\d+)\.js$/.exec(f);
    if (m) return m[1];
  }
  return null;
}

export async function checkSupabase({ fetch = globalThis.fetch, files }) {
  const current = vendoredVersion(files);
  if (!current) throw new Error('No encuentro vendor/supabase-X.Y.Z.js');
  const res = await fetch('https://registry.npmjs.org/@supabase/supabase-js/latest');
  if (!res.ok) throw new Error(`npm respondió ${res.status}`);
  const latest = (await res.json())?.version;
  if (!isNewer(latest, current)) return null;
  return {
    title: `Hay una versión nueva de supabase-js: ${latest}`,
    body: [
      `La web usa supabase-js ${current} (vendor/supabase-${current}.js) y ya está la ${latest}.`,
      '',
      `Novedades: https://github.com/supabase/supabase-js/releases`,
      '',
      'Para actualizar:',
      `1. Descargar https://cdn.jsdelivr.net/npm/@supabase/supabase-js@${latest}/dist/umd/supabase.js como vendor/supabase-${latest}.js y borrar la antigua.`,
      `2. Cambiar el nombre del archivo en js/account-ui.js y js/moderacion.js (const LIB).`,
      '3. Pasar las pruebas: npm test y npm run test:e2e.',
      '',
      'Si la versión nueva no corrige nada de seguridad, se puede esperar a la siguiente.',
    ].join('\n'),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = readdirSync(new URL('../vendor/', import.meta.url));
  const issue = await checkSupabase({ files });
  if (!issue) {
    console.log('supabase-js está al día.');
  } else {
    console.log(issue.title);
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `title=${issue.title}\nbody<<FIN_DEL_TEXTO\n${issue.body}\nFIN_DEL_TEXTO\n`);
    }
  }
}
