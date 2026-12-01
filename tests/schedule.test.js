import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatStartDay,
  formatStartTime,
  nextStartAt,
  parseStartTime,
  startsMatch,
} from '../src/core/schedule.js';

test('start times are parsed and validated', () => {
  assert.deepEqual(parseStartTime('23:00'), { hour: 23, minute: 0 });
  assert.deepEqual(parseStartTime('7:05'), { hour: 7, minute: 5 });
  assert.throws(() => parseStartTime('24:00'), /Invalid start time/);
  assert.throws(() => parseStartTime('11 pm'), /Invalid start time/);
});

test('nextStartAt uses today when the time is still ahead', () => {
  const now = new Date(2026, 10, 30, 22, 59, 0); // 30 Nov 2026, 22:59 local
  const at = nextStartAt(now, '23:00');

  assert.equal(at.getFullYear(), 2026);
  assert.equal(at.getMonth(), 10);
  assert.equal(at.getDate(), 30);
  assert.equal(at.getHours(), 23);
  assert.equal(at.getMinutes(), 0);
});

test('nextStartAt uses tomorrow once the time has passed', () => {
  const now = new Date(2026, 10, 30, 23, 30, 0); // 30 Nov 2026, 23:30 local
  const at = nextStartAt(now, '23:00');

  assert.equal(at.getMonth(), 11);
  assert.equal(at.getDate(), 1);
  assert.equal(at.getHours(), 23);
  assert.equal(at.getMinutes(), 0);
});

test('exactly at the start time rolls over to tomorrow', () => {
  const now = new Date(2026, 10, 30, 23, 0, 0);
  assert.equal(nextStartAt(now, '23:00').getDate(), 1);
});

test('Codeforces date and time formats', () => {
  const at = new Date(2026, 10, 30, 23, 0, 0); // 30 Nov 2026
  assert.equal(formatStartDay(at), 'Nov/30/2026');
  assert.equal(formatStartTime(at), '23:00');
});

test('saved start times are compared semantically, not as raw strings', () => {
  // Codeforces zero-pads single-digit days and may append seconds.
  assert.equal(startsMatch('Dec/01/2026', '23:00:00', 'Dec/1/2026', '23:00'), true);
  assert.equal(startsMatch('Dec/1/2026', '7:00', 'Dec/1/2026', '07:00'), true);
  assert.equal(startsMatch('Dec/02/2026', '23:00', 'Dec/1/2026', '23:00'), false);
  assert.equal(startsMatch('Dec/1/2026', '22:00', 'Dec/1/2026', '23:00'), false);
  assert.equal(startsMatch('not a date', '23:00', 'Dec/1/2026', '23:00'), false);
});
