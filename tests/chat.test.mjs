import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chatApi, cleanText, chatProblem, CHAT_ERRORS, explainChat, REPORT_REASONS, noticeText } from '../js/chat.js';
import { realtimeLive } from '../js/live.js';

// Los mismos casos que prueba la base de datos (tests/db/checks.sql): el navegador avisa igual que el servidor
const cases = JSON.parse(readFileSync(new URL('./chat-cases.json', import.meta.url), 'utf8'));

test('chatProblem: the same verdict as the server for every shared case', () => {
  for (const c of cases) assert.equal(chatProblem(c.text), c.problem, c.text.slice(0, 40));
});

test('cleanText: one space between words and none at the ends', () => {
  assert.equal(cleanText('  a \n  b '), 'a b');
  assert.equal(cleanText(null), '');
});

function fakeClient(reply = () => ({ data: null, error: null })) {
  const calls = [];
  return { calls, rpc: async (fn, args) => { calls.push([fn, args]); return reply(fn, args); } };
}

test('chatApi: calls the server functions with their argument names', async () => {
  const c = fakeClient();
  const api = chatApi(c);
  await api.send('u', 'hola');
  await api.remove(3);
  await api.read('u');
  await api.page('u');
  await api.page('u', 9);
  await api.acceptRules();
  await api.reportMessage(4, 'acoso', '');
  await api.reportName('u', 'otro', 'nota');
  await api.seen(5);
  assert.deepEqual(c.calls, [
    ['send_message', { p_to: 'u', p_body: 'hola' }],
    ['delete_message', { p_id: 3 }],
    ['mark_read', { p_user: 'u' }],
    ['conversation', { p_user: 'u', p_before: null }],
    ['conversation', { p_user: 'u', p_before: 9 }],
    ['accept_rules', undefined],
    ['report_message', { p_message: 4, p_reason: 'acoso', p_note: null }],
    ['report_name', { p_user: 'u', p_reason: 'otro', p_note: 'nota' }],
    ['seen_notice', { p_id: 5 }],
  ]);
});

test('chatApi: a server error reaches the caller', async () => {
  const api = chatApi(fakeClient(() => ({ data: null, error: new Error('normas') })));
  await assert.rejects(api.send('u', 'hola'), /normas/);
});

test('explainChat: chat errors first, then friends and profile errors', () => {
  for (const k of ['vacio', 'largo', 'enlace', 'correo', 'telefono', 'normas', 'suspendido', 'muchos_mensajes', 'no_existe',
    'motivo', 'nota', 'ya_denunciado', 'muchas_denuncias', 'no_moderador', 'accion', 'en_revision']) assert.ok(CHAT_ERRORS[k], k);
  assert.match(explainChat(new Error('en_revision')), /pausa/);
  assert.match(explainChat(new Error('telefono')), /teléfono/);
  assert.match(explainChat(new Error('muchos_mensajes')), /mensajes/);
  assert.match(explainChat(new Error('no_amigo')), /amigos/);
});

test('REPORT_REASONS: the five reasons the server accepts, with Spanish labels', () => {
  assert.deepEqual(REPORT_REASONS.map(r => r[0]), ['acoso', 'sexual', 'datos', 'spam', 'otro']);
  for (const [, label] of REPORT_REASONS) assert.ok(label.length > 3);
});

test('noticeText: says what was decided and why, and how long a suspension lasts', () => {
  const until = '2026-12-19T10:00:00Z';
  assert.match(noticeText({ kind: 'decision', action: 'suspender7', reason: 'acoso', until }),
    /suspendida hasta el 19 dic por insultos o acoso\. .*no puedes chatear, pedir amistad ni cambiar tu nombre/);
  assert.match(noticeText({ kind: 'decision', action: 'suspender', reason: 'sexual' }), /para siempre por contenido sexual/);
  assert.match(noticeText({ kind: 'decision', action: 'borrar', reason: 'datos' }), /borrado un mensaje tuyo por pedir datos personales o quedar/);
  assert.match(noticeText({ kind: 'decision', action: 'renombrar', reason: 'nombre' }), /«Jugador».*un nombre inapropiado/);
  assert.match(noticeText({ kind: 'decision', action: 'avisar', reason: 'spam' }), /Aviso.*spam/);
  assert.match(noticeText({ kind: 'decision', action: 'levantar', reason: 'revision' }), /levantado la suspensión/);
  for (const a of ['suspender7', 'suspender', 'borrar', 'renombrar', 'avisar'])
    assert.match(noticeText({ kind: 'decision', action: a, reason: 'otro', until }), /Si crees que es un error/, a);
  assert.equal(noticeText({ kind: 'report_done' }), 'Revisamos tu denuncia. Gracias por avisar.');
});

test('realtimeLive: listens to new and changed messages addressed to me, my messages being read, and stops', () => {
  const subs = [];
  let removed = null;
  const channel = { on(type, opts, fn) { subs.push([type, opts, fn]); return this; }, subscribe() { this.subscribed = true; return this; } };
  const client = { channel: name => { channel.name = name; return channel; }, removeChannel: ch => { removed = ch; } };
  const got = [];
  const live = realtimeLive(client, 'me');
  live.start({ onInsert: r => got.push(['new', r.id]), onUpdate: r => got.push(['upd', r.id]) });
  assert.equal(channel.name, 'chat-me');
  assert.ok(channel.subscribed);
  assert.deepEqual(subs.map(s => [s[0], s[1]]), [
    ['postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'to_id=eq.me' }],
    ['postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: 'to_id=eq.me' }],
    ['postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: 'from_id=eq.me' }],
  ]);
  subs[0][2]({ new: { id: 1 } });
  subs[1][2]({ new: { id: 2 } });
  subs[2][2]({ new: { id: 3 } });
  assert.deepEqual(got, [['new', 1], ['upd', 2], ['upd', 3]], 'también cuando el otro lee mis mensajes (para «Visto»)');
  live.stop();
  assert.equal(removed, channel);
});
