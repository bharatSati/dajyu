import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addBanned,
  bannedRating,
  buildBanned,
  createBanned,
  isBanned,
} from '../src/core/banned.js';
import {
  assignIndices,
  buildProblemLookups,
  cleanContestTitle,
  hasStarted,
  matchProblemSource,
  nextFreeIndex,
  parseContestStart,
  planCheck,
} from '../src/core/check.js';
import { PoolExhaustedError } from '../src/core/selector.js';

function problem(contestId, index, name, rating, extra = {}) {
  return { contestId, index, name, rating, tags: [], ...extra };
}

test('an exact source code wins over a same-title problem of another rating', () => {
  const lookups = buildProblemLookups([
    problem(1000, 'A', 'Game', 800),
    problem(1001, 'B', 'Game', 1000),
    problem(1002, 'C', 'Solo', 1200),
  ]);

  const exact = matchProblemSource(
    { index: 'B', name: 'Game', sourceContestId: 1001, sourceIndex: 'B' },
    lookups,
  );
  assert.equal(exact.reason, 'code');
  assert.equal(exact.original.rating, 1000);

  const unique = matchProblemSource({ index: 'X', name: 'Solo' }, lookups);
  assert.equal(unique.reason, 'name');
  assert.equal(unique.original.rating, 1200);

  const shared = matchProblemSource({ index: 'A', name: 'Game' }, lookups);
  assert.equal(shared.reason, 'ambiguous');
  assert.equal(shared.original, null);

  assert.equal(matchProblemSource({ index: 'Z', name: 'Nope' }, lookups).reason, 'missing');
});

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

  assert.equal(isBanned(banned, { name: 'One' }), true);
  assert.equal(bannedRating(banned, { name: 'One' }), 1200);
  assert.equal(isBanned(banned, { name: 'Two' }), true);
  assert.equal(bannedRating(banned, { name: 'Two' }), null);
  assert.equal(isBanned(banned, { name: 'Three' }), false);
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

  assert.equal(bannedRating(banned, { name: 'One' }), 1300);
});

test('planCheck replaces only banned problems with the same rating', () => {
  const current = [problem(1, 'A', 'One', 1200), problem(2, 'B', 'Two', 1600)];
  const banned = createBanned();
  addBanned(banned, { name: 'One', rating: 1200 });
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
    banned: createBanned(),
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

test('planCheck removes surplus problems down to the problem count', () => {
  const current = [
    problem(1, 'A', 'One', 800),
    problem(2, 'B', 'Two', 900),
    problem(3, 'C', 'Three', 1000),
  ];

  const plan = planCheck({
    current,
    banned: createBanned(),
    pool: new Map(),
    desiredRatings: [800, 900],
    problemCount: 2,
  });

  assert.deepEqual(plan.keep.map((entry) => entry.name), ['One', 'Two']);
  assert.deepEqual(plan.remove.map((entry) => entry.name), ['Three']);
  assert.equal(plan.replace.length, 0);
  assert.equal(plan.fill.length, 0);
  assert.equal(plan.expected.length, 2);
});

test('planCheck drops a surplus problem without replacing it', () => {
  const current = [
    problem(1, 'A', 'One', 800),
    problem(2, 'B', 'Two', 900),
    problem(3, 'C', 'Solved', 1000),
  ];
  const banned = createBanned();
  addBanned(banned, { name: 'Solved', rating: 1000 });

  const plan = planCheck({
    current,
    banned,
    pool: new Map([[1000, [problem(4, 'D', 'Clean', 1000)]]]),
    desiredRatings: [800, 900],
    problemCount: 2,
  });

  assert.deepEqual(plan.remove.map((entry) => entry.name), ['Solved']);
  assert.equal(plan.replace.length, 0);
  assert.deepEqual(plan.expected.map((entry) => entry.name), ['One', 'Two']);
});

test('planCheck prefers a clean problem over replacing a solved one', () => {
  const current = [
    problem(1, 'A', 'Solved', 1000),
    problem(2, 'B', 'Clean', 1000),
  ];
  const banned = createBanned();
  addBanned(banned, { name: 'Solved', rating: 1000 });
  const pool = new Map([[1000, [problem(3, 'C', 'Spare', 1000)]]]);

  const plan = planCheck({
    current,
    banned,
    pool,
    desiredRatings: [1000],
    problemCount: 1,
  });

  assert.deepEqual(plan.keep.map((entry) => entry.name), ['Clean']);
  assert.equal(plan.replace.length, 0);
  assert.deepEqual(plan.remove.map((entry) => entry.name), ['Solved']);
  assert.equal(plan.fill.length, 0);
});

test('planCheck honours duplicate ratings in the settings', () => {
  const current = [
    problem(1, 'A', 'One', 1000),
    problem(2, 'B', 'Two', 1000),
    problem(3, 'C', 'Three', 1000),
  ];

  const plan = planCheck({
    current,
    banned: createBanned(),
    pool: new Map(),
    desiredRatings: [1000, 1000],
    problemCount: 2,
  });

  assert.deepEqual(plan.keep.map((entry) => entry.name), ['One', 'Two']);
  assert.deepEqual(plan.remove.map((entry) => entry.name), ['Three']);
  assert.equal(plan.fill.length, 0);
});

test('planCheck drops an unrequested rating and fills the required one', () => {
  const current = [problem(1, 'A', 'Easy', 800), problem(2, 'B', 'High', 1400)];
  const pool = new Map([[1000, [problem(3, 'C', 'Wanted', 1000)]]]);

  const plan = planCheck({
    current,
    banned: createBanned(),
    pool,
    desiredRatings: [800, 1000],
    problemCount: 2,
  });

  assert.deepEqual(plan.keep.map((entry) => entry.name), ['Easy']);
  assert.deepEqual(plan.remove.map((entry) => entry.name), ['High']);
  assert.deepEqual(plan.fill.map((entry) => entry.name), ['Wanted']);
  assert.equal(plan.fill[0].rating, 1000);
  assert.deepEqual(plan.expected.map((entry) => entry.rating).sort((a, b) => a - b), [800, 1000]);
});

test('planCheck can leave missing slots when fillMissing is false', () => {
  const plan = planCheck({
    current: [],
    banned: createBanned(),
    pool: new Map([[1200, [problem(1, 'A', 'One', 1200)]]]),
    desiredRatings: [1200, 1300],
    problemCount: 2,
    fillMissing: false,
  });

  assert.equal(plan.fill.length, 0);
  assert.equal(plan.missingCount, 2);
});

test('planCheck keeps a distinct same-title problem that only another rating bans', () => {
  const banned = createBanned();
  addBanned(banned, { contestId: 1000, index: 'A', name: 'Game', rating: 800 });

  const plan = planCheck({
    current: [problem(2000, 'B', 'Game', 1000)],
    banned,
    pool: new Map(),
    desiredRatings: [1000],
    problemCount: 1,
  });

  assert.deepEqual(plan.keep.map((entry) => entry.name), ['Game']);
  assert.equal(plan.replace.length, 0);
});

test('planCheck throws a clear error when a rating has no clean problem left', () => {
  const current = [problem(1, 'A', 'One', 1200)];
  const banned = createBanned();
  addBanned(banned, { name: 'One', rating: 1200 });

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
