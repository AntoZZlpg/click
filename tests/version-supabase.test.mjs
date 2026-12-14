// Aviso de versión nueva de supabase-js (scripts/version-supabase.mjs, lo lanza GitHub cada mes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewer, vendoredVersion, checkSupabase } from '../scripts/version-supabase.mjs';

test('version: compares versions number by number, not as text', () => {
  assert.equal(isNewer('2.120.1', '2.120.0'), true);
  assert.equal(isNewer('2.121.0', '2.120.9'), true);
  assert.equal(isNewer('3.0.0', '2.999.999'), true);
  assert.equal(isNewer('2.120.0', '2.120.0'), false);
  assert.equal(isNewer('2.99.0', '2.120.0'), false);
  assert.equal(isNewer('2.121.0-beta.1', '2.120.0'), false, 'las de prueba no cuentan');
});

test('version: finds the version we use from the vendor file name', () => {
  assert.equal(vendoredVersion(['supabase-LICENSE', 'supabase-2.120.0.js']), '2.120.0');
  assert.equal(vendoredVersion(['otra.js']), null);
});

const reg = version => async url => {
  assert.match(url, /registry\.npmjs\.org\/@supabase\/supabase-js\/latest$/);
  return { ok: true, status: 200, json: async () => ({ version }) };
};

test('version: nothing to say when we are up to date', async () => {
  assert.equal(await checkSupabase({ fetch: reg('2.120.0'), files: ['supabase-2.120.0.js'] }), null);
});

test('version: a newer version gives an issue saying what to change', async () => {
  const issue = await checkSupabase({ fetch: reg('2.125.3'), files: ['supabase-2.120.0.js'] });
  assert.match(issue.title, /supabase-js/);
  assert.match(issue.title, /2\.125\.3/);
  assert.match(issue.body, /2\.120\.0/);
  assert.match(issue.body, /js\/account-ui\.js/);
  assert.match(issue.body, /js\/moderacion\.js/);
  assert.match(issue.body, /npm test/);
});

test('version: if the registry does not answer, it fails (so GitHub tells)', async () => {
  await assert.rejects(checkSupabase({ fetch: async () => ({ ok: false, status: 503 }), files: ['supabase-2.120.0.js'] }), /503/);
  await assert.rejects(checkSupabase({ fetch: reg('2.125.3'), files: [] }), /vendor/);
});
