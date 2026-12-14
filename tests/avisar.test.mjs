import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportMail, notify } from '../supabase/functions/avisar-denuncias/notify.js';

const due = { new: 2, pending: 5, to: ['mod@ejemplo.test'], since: '2026-12-14T10:00:00Z' };

test('reportMail: says how many reports there are and where to review them, nothing else', () => {
  const m = reportMail(due, 'web@ejemplo.test');
  assert.deepEqual(m.sender, { email: 'web@ejemplo.test', name: 'CLICK!' });
  assert.deepEqual(m.to, [{ email: 'mod@ejemplo.test' }]);
  assert.equal(m.subject, 'CLICK!: 2 denuncias nuevas');
  assert.match(m.textContent, /2 denuncias nuevas \(5 pendientes en total\)/);
  assert.match(m.textContent, /https:\/\/click-psi-eight\.vercel\.app\/moderacion\.html/);
  assert.match(m.textContent, /no incluye/);
  assert.equal(reportMail({ ...due, new: 1, pending: 1 }, 'w@x.test').subject, 'CLICK!: 1 denuncia nueva');
  assert.match(reportMail({ ...due, new: 1, pending: 1 }, 'w@x.test').textContent, /^Hay 1 denuncia nueva \(1 pendiente en total\)\./);
});

test('notify: does nothing when the database says it is not time', async () => {
  const sent = [];
  assert.equal(await notify({ due: async () => null, undo: async () => {}, send: async m => sent.push(m), from: 'w@x.test' }), 'nada');
  assert.equal(sent.length, 0);
});

test('notify: sends one mail to moderation', async () => {
  const sent = [];
  assert.equal(await notify({ due: async () => due, undo: async () => assert.fail('no deshace'), send: async m => sent.push(m), from: 'w@x.test' }), 'enviado');
  assert.equal(sent.length, 1);
});

test('notify: with nobody to write to, it sends nothing', async () => {
  const sent = [];
  assert.equal(await notify({ due: async () => ({ ...due, to: [] }), undo: async () => {}, send: async m => sent.push(m), from: 'w@x.test' }), 'sin_moderacion');
  assert.equal(sent.length, 0);
});

test('notify: if the mail does not go out, it gives the turn back so it is tried again', async () => {
  const undone = [];
  await assert.rejects(
    notify({ due: async () => due, undo: async s => undone.push(s), send: async () => { throw new Error('Brevo 401'); }, from: 'w@x.test' }),
    /Brevo 401/);
  assert.deepEqual(undone, ['2026-12-14T10:00:00Z']);
});

test('notify: if giving the turn back also fails, the original error is the one reported', async () => {
  await assert.rejects(
    notify({ due: async () => due, undo: async () => { throw new Error('respuesta vacía'); }, send: async () => { throw new Error('Brevo 401'); }, from: 'w@x.test' }),
    /Brevo 401/);
});
