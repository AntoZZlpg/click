import { test } from 'node:test';
import assert from 'node:assert/strict';
import { friendsApi, cleanCode, compareLists, explainFriend, nameOf, FRIEND_ERRORS } from '../js/friends.js';
import { PROFILE_ERRORS } from '../js/profile.js';

test('cleanCode: accepts the code however it is typed', () => {
  for (const s of ['CK-12345678', 'ck-1234 5678', 'CK12345678', '12345678', ' ck 12-34-56-78 ']) assert.equal(cleanCode(s), 'CK-12345678', s);
  for (const s of ['CK-1234567', 'AB-12345678', '', 'CK-123456789', null]) assert.equal(cleanCode(s), null, String(s));
});

test('compareLists: both, only theirs and only mine, without repeats', () => {
  assert.deepEqual(compareLists(['1', '2', '3'], ['3', '4', '1', '4']), { both: ['3', '1'], onlyThem: ['4'], onlyMe: ['2'] });
  assert.deepEqual(compareLists([5, 6], [6]), { both: ['6'], onlyThem: [], onlyMe: ['5'] });
  assert.deepEqual(compareLists([], []), { both: [], onlyThem: [], onlyMe: [] });
});

function fakeClient(reply = () => ({ data: null, error: null })) {
  const calls = [];
  return { calls, rpc: async (fn, args) => { calls.push([fn, args]); return reply(fn, args); } };
}

test('friendsApi: calls the server functions with their argument names', async () => {
  const c = fakeClient();
  const api = friendsApi(c);
  await api.list();
  await api.add('CK-1');
  await api.answer(7, true);
  await api.cancel(8);
  await api.remove('u');
  await api.block('u');
  await api.unblock('u');
  await api.profile('u');
  await api.recommend('u', '5000');
  await api.conversation('u');
  assert.deepEqual(c.calls, [
    ['my_friends', undefined],
    ['send_friend_request', { p_code: 'CK-1' }],
    ['answer_friend_request', { p_id: 7, p_accept: true }],
    ['cancel_friend_request', { p_id: 8 }],
    ['remove_friend', { p_user: 'u' }],
    ['block_user', { p_user: 'u' }],
    ['unblock_user', { p_user: 'u' }],
    ['friend_profile', { p_user: 'u' }],
    ['recommend_game', { p_user: 'u', p_game: 5000 }],
    ['conversation', { p_user: 'u' }],
  ]);
});

test('friendsApi: a refused code becomes an error; server errors are rethrown', async () => {
  await assert.rejects(friendsApi(fakeClient(() => ({ data: { error: 'codigo' }, error: null }))).add('x'), { message: 'codigo' });
  assert.deepEqual(await friendsApi(fakeClient(() => ({ data: { status: 'sent' }, error: null }))).add('x'), { status: 'sent' });
  await assert.rejects(friendsApi(fakeClient(() => ({ data: null, error: { message: 'no_amigo' } }))).profile('u'), { message: 'no_amigo' });
});

test('explainFriend: friend errors in Spanish, the rest like the profile', () => {
  assert.match(explainFriend({ message: 'intentos' }), /una hora/);
  assert.match(explainFriend({ message: 'codigo' }), /No hay nadie con ese código/);
  assert.equal(explainFriend({ message: 'aal2' }), PROFILE_ERRORS.aal2);
  for (const k of ['codigo', 'eres_tu', 'intentos', 'ya_amigos', 'ya_enviada', 'muchas_pendientes', 'muchos_amigos', 'sin_nombre', 'bloqueado', 'no_amigo', 'no_existe', 'juego', 'muchos_mensajes']) assert.ok(FRIEND_ERRORS[k], k);
});

test('nameOf: someone without a name shows as «Jugador»', () => {
  assert.equal(nameOf({ name: 'Leo' }), 'Leo');
  assert.equal(nameOf({ name: null }), 'Jugador');
});
