import assert from 'node:assert/strict';
import test from 'node:test';

import { buildBanned } from '../src/core/banned.js';
import {
  assignIndices,
  cleanContestTitle,
  hasStarted,
  nextFreeIndex,
  parseContestStart,
  planCheck,
} from '../src/core/check.js';
import { PoolExhaustedError } from '../src/core/selector.js';

function problem(contestId, index, name, rating, extra = {}) {
  return { contestId, index, name, rating, tags: [], ...extra };
}

test('buildBanned keeps the rating of every solved problem', async () => {
  const banned = await buildBanned(['alice'], {
    async userStatus() {
      return [
        { verdict: 'OK', problem: { name: 'One', rating: 1200 } },
        { verdict: 'OK', problem: { name: 'Two' } },
        { verdict: 'WRONG_ANSWER', problem: { name: 'Three', rating: 800 } },
      ];
    },
  });

  assert.equal(banned.has('one'), true);
  assert.equal(banned.get('one'), 1200);
  assert.equal(banned.has('two'), true);
  assert.equal(banned.get('two'), null);
  assert.equal(banned.has('three'), false);
});

test('buildBanned upgrades a rating when a later copy has one', async () => {
  const banned = await buildBanned(['alice'], {
    async userStatus() {
      return [
        { verdict: 'OK', problem: { name: 'One' } },
        { verdict: 'OK', problem: { name: 'One', rating: 1300 } },
      ];
    },
  });

  assert.equal(banned.get('one'), 1300);
});

test('planCheck replaces only banned problems with the same rating', () => {
  const current = [problem(1, 'A', 'One', 1200), problem(2, 'B', 'Two', 1600)];
  const banned = new Map([['one', 1200]]);
  const pool = new Map([
    [1200, [problem(3, 'C', 'Replacement', 1200)]],
    [1600, [problem(4, 'D', 'Other', 1600)]],
  ]);

  const plan = planCheck({
    current,
    banned,
    pool,
    desiredRatings: [1200, 1600],
    problemCount: 2,
  });

  assert.deepEqual(plan.keep.map((entry) => entry.name), ['Two']);
  assert.equal(plan.replace.length, 1);
  assert.equal(plan.replace[0].old.name, 'One');
  assert.equal(plan.replace[0].new.name, 'Replacement');
  assert.equal(plan.replace[0].new.rating, 1200);
  assert.equal(plan.fill.length, 0);
  assert.deepEqual(plan.expected.map((entry) => entry.name), ['Two', 'Replacement']);
});

test('planCheck fills to the intended count with distinct ratings', () => {
  const current = [problem(1, 'A', 'One', 1200)];
  const pool = new Map([
    [1200, [problem(2, 'B', 'Same', 1200)]],
    [1300, [problem(3, 'C', 'P13', 1300)]],
    [1400, [problem(4, 'D', 'P14', 1400)]],
    [1500, [problem(5, 'E', 'P15', 1500)]],
    [1600, [problem(6, 'F', 'P16', 1600)]],
  ]);

  const plan = planCheck({
    current,
    banned: new Map(),
    pool,
    desiredRatings: [1200, 1300, 1400, 1500, 1600],
    problemCount: 5,
    rng: () => 0,
  });

  assert.equal(plan.keep.length, 1);
  assert.equal(plan.replace.length, 0);
  assert.equal(plan.fill.length, 4);

  const ratings = [plan.keep[0], ...plan.fill].map((entry) => entry.rating);
  assert.equal(new Set(ratings).size, 5);
  assert.equal(ratings.includes(1200), true);
});

test('planCheck can leave missing slots when fillMissing is false', () => {
  const plan = planCheck({
    current: [],
    banned: new Map(),
    pool: new Map([[1200, [problem(1, 'A', 'One', 1200)]]]),
    desiredRatings: [1200, 1300],
    problemCount: 2,
    fillMissing: false,
  });

  assert.equal(plan.fill.length, 0);
  assert.equal(plan.missingCount, 2);
});

test('planCheck throws a clear error when a rating has no clean problem left', () => {
  const current = [problem(1, 'A', 'One', 1200)];
  const banned = new Map([['one', 1200]]);

  assert.throws(
    () =>
      planCheck({
        current,
        banned,
        pool: new Map(),
        desiredRatings: [1200],
        problemCount: 1,
      }),
    PoolExhaustedError,
  );
});

test('problem indices follow the mashup editor rules', () => {
  assert.deepEqual(assignIndices([], 3), ['A', 'B', 'C']);
  assert.deepEqual(assignIndices(['A', 'B'], 2), ['C', 'D']);
  assert.deepEqual(assignIndices(['A', 'C'], 1), ['B']);
  assert.deepEqual(assignIndices(['1', '2'], 1), ['3']);
  assert.equal(nextFreeIndex(['A', 'B', 'C']), 'D');
});

test('listing titles drop the navigation links', () => {
  assert.equal(
    cleanContestTitle('Chole_Bhature (2) - 30 Nov 2026 Enter »'),
    'Chole_Bhature (2) - 30 Nov 2026',
  );
  assert.equal(
    cleanContestTitle('Chole_Bhature (1) - 11 Sept 2026 Enter » Virtual participation »'),
    'Chole_Bhature (1) - 11 Sept 2026',
  );
  assert.equal(cleanContestTitle('Plain title'), 'Plain title');
  assert.equal(cleanContestTitle(undefined), '');
});

test('contest start times are parsed and compared locally', () => {
  const start = parseContestStart('Nov/30/2026 23:00UTC+5.5');
  assert.equal(start.getFullYear(), 2026);
  assert.equal(start.getMonth(), 10);
  assert.equal(start.getDate(), 30);
  assert.equal(start.getHours(), 23);

  assert.equal(hasStarted('Nov/30/2026 23:00UTC+5.5', new Date(2026, 10, 30, 22, 0)), false);
  assert.equal(hasStarted('Nov/30/2026 23:00UTC+5.5', new Date(2026, 10, 30, 23, 1)), true);
  assert.equal(parseContestStart('not a date'), null);
});
