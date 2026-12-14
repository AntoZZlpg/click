// La política de seguridad (CSP de vercel.json) solo deja ejecutar los scripts en línea que conocemos, por su hash.
// Si cambias uno de esos scripts, esta prueba dice qué hash poner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { handle } from '../api/juego.mjs';

const root = new URL('..', import.meta.url);
const csp = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8')).headers
  .flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy').value;
const directive = name => csp.split(';').map(d => d.trim().split(/\s+/)).find(([n]) => n === name)?.slice(1) ?? [];
const pages = readdirSync(root).filter(f => f.endsWith('.html'));
const inline = html => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const sha = code => `'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`;

test('csp: scripts only from the site, Cloudflare and the known inline ones; nothing «unsafe»', () => {
  const src = directive('script-src');
  assert.ok(src.length, 'hay script-src');
  assert.ok(!src.some(s => /unsafe/.test(s)), `script-src sin unsafe-*: ${src.join(' ')}`);
  const hashes = src.filter(s => s.startsWith("'sha256-"));
  const wanted = [...new Set(pages.flatMap(p => inline(readFileSync(new URL(p, root), 'utf8')).map(sha)))].sort();
  assert.deepEqual([...hashes].sort(), wanted, 'los hashes de vercel.json tienen que ser los de los scripts en línea');
  assert.deepEqual(src.filter(s => !s.startsWith("'sha256-")).sort(), ["'self'", 'https://challenges.cloudflare.com']);
});

test('csp: no page uses on…= attributes or javascript: links (the CSP would block them)', () => {
  for (const p of pages) {
    const html = readFileSync(new URL(p, root), 'utf8');
    assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=/i, p);
    assert.doesNotMatch(html, /javascript:/i, p);
  }
});

test('csp: the shared game page redirects without an inline script', async () => {
  const fetch = async () => new Response(JSON.stringify([{ id: 5000, slug: 'juego', title: 'Juego', cover_id: null, platforms: [], genres: [] }]),
    { headers: { 'content-type': 'application/json' } });
  const res = await handle(new Request('https://click-psi-eight.vercel.app/api/juego?game=5000-juego'), { fetch });
  const html = await res.text();
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /http-equiv="refresh" content="0; url=/);
});
