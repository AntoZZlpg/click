// Errores del navegador (js/errors.js): cuáles se apuntan y cómo se describen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeError, initErrorLog } from '../js/errors.js';

const ORIGIN = 'https://click.ejemplo';
const err = (o) => ({ type: 'error', ...o });
const rej = (reason) => ({ type: 'unhandledrejection', reason });

test('errors: an error in our own code is described with its file and line, without «Uncaught»', () => {
  assert.equal(describeError(err({ message: 'Uncaught TypeError: x is undefined', filename: `${ORIGIN}/js/app.js?v=2`, lineno: 10 }), ORIGIN),
    'TypeError: x is undefined (app.js:10)');
});

test('errors: errors from other sites, extensions or with no details are ignored', () => {
  assert.equal(describeError(err({ message: 'boom', filename: 'chrome-extension://abc/content.js', lineno: 1 }), ORIGIN), null);
  assert.equal(describeError(err({ message: 'boom', filename: 'https://challenges.cloudflare.com/turnstile/v0/api.js', lineno: 1 }), ORIGIN), null);
  assert.equal(describeError(err({ message: 'Script error.', filename: '', lineno: 0 }), ORIGIN), null);
  assert.equal(describeError(err({ message: '', filename: `${ORIGIN}/js/app.js` }), ORIGIN), null);
});

test('errors: a promise that fails with nobody catching it is described too', () => {
  assert.equal(describeError(rej(Object.assign(new TypeError('falta algo'))), ORIGIN), 'Promesa: TypeError: falta algo');
  assert.equal(describeError(rej('texto suelto'), ORIGIN), 'Promesa: texto suelto');
  assert.equal(describeError(rej(undefined), ORIGIN), 'Promesa: sin motivo');
});

test('errors: a failed connection is not our bug, so it is not sent', () => {
  assert.equal(describeError(rej(new TypeError('Failed to fetch')), ORIGIN), null);
  assert.equal(describeError(rej(new TypeError('NetworkError when attempting to fetch resource.')), ORIGIN), null);
  assert.equal(describeError(rej(new TypeError('Load failed')), ORIGIN), null);
});

test('errors: each different error is sent once, and at most five per page', () => {
  const target = new EventTarget();
  const sent = [];
  initErrorLog({ target, origin: ORIGIN, page: () => '/', send: (page, message) => sent.push([page, message]) });
  const fire = (message) => {
    const e = new Event('error');
    Object.assign(e, { message, filename: `${ORIGIN}/js/app.js`, lineno: 1 });
    target.dispatchEvent(e);
  };
  fire('Uncaught Error: a'); fire('Uncaught Error: a');
  for (const m of ['b', 'c', 'd', 'e', 'f', 'g']) fire(`Uncaught Error: ${m}`);
  assert.deepEqual(sent.map(s => s[1]), ['Error: a (app.js:1)', 'Error: b (app.js:1)', 'Error: c (app.js:1)', 'Error: d (app.js:1)', 'Error: e (app.js:1)']);
  assert.equal(sent[0][0], '/');
});

test('errors: if sending fails, nothing else breaks', () => {
  const target = new EventTarget();
  initErrorLog({ target, origin: ORIGIN, page: () => '/', send: () => { throw new Error('sin red'); } });
  const e = new Event('unhandledrejection');
  e.reason = new Error('x');
  assert.doesNotThrow(() => target.dispatchEvent(e));
});
