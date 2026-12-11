// Nombres de perfil: las mismas reglas que la base de datos (0007: update_profile y norm_name),
// para avisar al momento. Quien decide es el servidor.
const FROM = 'áàäâãéèëêíìïîóòöôõúùüûñç10435@';
const TO = 'aaaaaeeeeiiiiooooouuuuncioaesa';
const FORMAT = /^[A-Za-zÀ-ÖØ-öø-ÿ0-9 _-]{3,20}$/;

// Palabras que no valen en un nombre, ya normalizadas (la misma lista que public.banned_words)
export const BANNED = 'puta puto mierda cabron gilipolas pendejo pendeja maricon joder folar culero culiao imbecil idiota estupido estupida subnormal retrasado mongolo panocha chingada chingar mamon mamada ojete cipote gonorea malparido mamaguevo chupamela violar violacion pedofilo pederasta hitler porno fuck shit bitch cunt niger niga fagot whore slut ashole bastard retard wanker pusy twat'.split(' ');

export const cleanName = s => String(s ?? '').trim().replace(/\s+/g, ' ');

export function normName(s) {
  const lower = String(s ?? '').toLowerCase();
  let out = '';
  for (const ch of lower) {
    const i = FROM.indexOf(ch);
    out += i < 0 ? ch : TO[i];
  }
  return out.replace(/[ _-]/g, '').replace(/(.)\1+/g, '$1');
}

/** null si vale; 'nombre' si no tiene el formato; 'palabra' si lleva algo prohibido */
export function nameProblem(s) {
  const name = cleanName(s);
  if (!FORMAT.test(name)) return 'nombre';
  const n = normName(name);
  return BANNED.some(w => n.includes(w)) ? 'palabra' : null;
}
