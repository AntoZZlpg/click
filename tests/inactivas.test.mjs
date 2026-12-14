// Aviso por correo a las cuentas que llevan 2 años sin entrar (supabase/functions/avisar-inactivas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inactiveMail, warnInactive } from '../supabase/functions/avisar-inactivas/inactive.js';

const FROM = 'no-responder@ejemplo.test';
const D = (n) => ({ id: `id${n}`, email: `p${n}@ejemplo.test`, delete_on: '2029-01-14' });

test('inactivas: the mail says when the account will be deleted and how to keep it, to that person only', () => {
  const m = inactiveMail(D(1), FROM);
  assert.deepEqual(m.to, [{ email: 'p1@ejemplo.test' }]);
  assert.deepEqual(m.sender, { email: FROM, name: 'CLICK!' });
  assert.match(m.subject, /CLICK!/);
  assert.match(m.subject, /14 de enero de 2029/);
  assert.match(m.textContent, /2 años/);
  assert.match(m.textContent, /14 de enero de 2029/);
  assert.match(m.textContent, /https:\/\/click-psi-eight\.vercel\.app/);
  assert.match(m.textContent, /no tienes que hacer nada/i);
});

test('inactivas: nothing due, nothing sent', async () => {
  const sent = [];
  assert.deepEqual(await warnInactive({ due: async () => [], undo: async () => {}, send: async m => sent.push(m), from: FROM }), { sent: 0, failed: 0 });
  assert.equal(sent.length, 0);
});

test('inactivas: one mail per person; the ones that fail are given back to try another day', async () => {
  const undone = [];
  const send = async m => { if (m.to[0].email === 'p2@ejemplo.test') throw new Error('Brevo 500'); };
  const r = await warnInactive({ due: async () => [D(1), D(2), D(3)], undo: async ids => undone.push(...ids), send, from: FROM });
  assert.deepEqual(r, { sent: 2, failed: 1 });
  assert.deepEqual(undone, ['id2']);
});

test('inactivas: if every mail fails, the error is reported (and all are given back)', async () => {
  const undone = [];
  await assert.rejects(
    warnInactive({ due: async () => [D(1), D(2)], undo: async ids => undone.push(...ids), send: async () => { throw new Error('Brevo 401'); }, from: FROM }),
    /Brevo 401/);
  assert.deepEqual(undone, ['id1', 'id2']);
});
