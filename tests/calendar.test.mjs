import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, countdown, planCalendar } from '../js/calendar.js';
import { RELEASES } from '../js/releases.js';

const DEC10 = new Date(2026, 11, 10, 15, 30);

test('daysUntil counts whole calendar days from today', () => {
  assert.equal(daysUntil('2027-01-28', DEC10), 49);
  assert.equal(daysUntil('2026-12-10', DEC10), 0);
  assert.equal(daysUntil('2026-12-09', DEC10), -1);
});

test('countdown reads naturally', () => {
  assert.equal(countdown(0), 'Hoy');
  assert.equal(countdown(1), 'Mañana');
  assert.equal(countdown(49), 'En 49 días');
});

const R = [
  { id: 'a', title: 'A', date: '2027-01-28' },
  { id: 'b', title: 'B', date: '2026-12-15' },
  { id: 'old', title: 'Old', date: '2026-12-01' },
  { id: 'm', title: 'M', date: '2027-01' },
  { id: 'c', title: 'C', date: '2027-01-07' },
  { id: 'w', title: 'W', window: '2027', sort: '2027-12-31' },
  { id: 'h', title: 'H', window: 'Primer semestre de 2027', sort: '2027-06-30' },
];

test('planCalendar groups upcoming releases by month and leaves out the past', () => {
  const plan = planCalendar(R, DEC10);
  assert.equal(plan.next.id, 'b');
  assert.deepEqual(plan.months.map(m => m.label), ['Diciembre de 2026', 'Enero de 2027']);
  assert.deepEqual(plan.months[1].items.map(i => i.id), ['c', 'a', 'm'], 'month-only dates go last');
  assert.deepEqual(plan.later.map(i => i.id), ['h', 'w']);
  assert.ok(!JSON.stringify(plan).includes('"old"'));
});

test('release data is well formed', () => {
  const ids = new Set();
  for (const r of RELEASES) {
    assert.ok(r.id && !ids.has(r.id), `unique id ${r.id}`); ids.add(r.id);
    assert.ok(r.title && r.by, `title and studio for ${r.id}`);
    assert.ok(/^\d{4}-\d{2}(-\d{2})?$/.test(r.date || '') || (r.window && r.sort), `date or window for ${r.id}`);
  }
  assert.ok(RELEASES.length >= 20);
});
