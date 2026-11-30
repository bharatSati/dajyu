import assert from 'node:assert/strict';
import test from 'node:test';

import { createMashup, queryMashupProblems } from '../src/browser/mashup.js';
import { problemCode, problemKey } from '../src/core/keys.js';
import { buildBanned } from '../src/core/banned.js';
import { buildPool, passesFilters } from '../src/core/pool.js';
import { mergeParticipants } from '../src/core/participants.js';
import { formatDate, formatTitle } from '../src/core/title.js';
import { PoolExhaustedError, repair, selectNew } from '../src/core/selector.js';

function problem(contestId, index, name, rating, tags = []) {
  return { contestId, index, name, rating, tags };
}

const problems = [
  problem(1000, 'A', 'Shared Name', 1200, ['math']),
  problem(1001, 'A', 'Shared Name', 1200, ['math']),
  problem(1002, 'B', 'Other Problem', 1200, ['dp']),
  problem(900, 'C', 'Old Problem', 900, ['math']),
  problem(1004, 'D', 'Interactive Problem', 1200, ['interactive']),
  problem(1005, 'E', 'Unrated Problem', undefined, []),
  problem(1006, 'F', 'Two Sum', 1600, ['dp', 'math']),
];

test('problem identity is the normalised name', () => {
  assert.equal(problemKey({ name: '  Two   Sum ' }), 'two sum');
  assert.equal(problemKey({ name: 'ＴＷＯ SUM' }), 'two sum');
  assert.equal(problemCode({ contestId: 2039, index: 'C1' }), '2039C1');
  assert.equal(problemCode({ name: 'missing ids' }), '');
});

test('solved problems are banned by name across contest copies', async () => {
  const calls = [];
  const fakeCf = {
    async userStatus(handle) {
      calls.push(handle);
      return [
        { verdict: 'OK', problem: { contestId: 1001, index: 'A', name: 'Shared Name' } },
        { verdict: 'WRONG_ANSWER', problem: { contestId: 1002, index: 'B', name: 'Other Problem' } },
      ];
    },
  };

  const banned = await buildBanned(['alice', 'bob'], fakeCf);
  assert.deepEqual(calls, ['alice', 'bob']);
  assert.equal(banned.has('shared name'), true);
  assert.equal(banned.has('other problem'), false);
});

test('unknown handles can be skipped without weakening the ban list', async () => {
  const fakeCf = {
    async userStatus(handle) {
      if (handle === 'ghost') throw new Error('handles: User with handle ghost not found');
      return [{ verdict: 'OK', problem: { name: 'Shared Name' } }];
    },
  };

  const invalid = [];
  const banned = await buildBanned(['ghost', 'alice'], fakeCf, {
    onInvalidHandle: (handle) => invalid.push(handle),
  });

  assert.deepEqual(invalid, ['ghost']);
  assert.equal(banned.has('shared name'), true);
});

test('pool filters ratings, old contests, tags and duplicate names', () => {
  const pool = buildPool(problems, new Set(['other problem']), {
    minContestId: 1000,
    include: [],
    exclude: ['interactive'],
  }, () => 0);

  assert.deepEqual(
    [...pool.get(1200)].map((item) => item.name),
    ['Shared Name'],
  );
  assert.equal(pool.has(900), false);
  assert.equal(pool.has(1600), true);
  assert.equal(passesFilters(problems[4], { exclude: ['interactive'] }), false);
  assert.equal(passesFilters(problems[5], {}), false);
});

test('selectNew picks one unused problem per rating', () => {
  const pool = new Map([
    [1200, [problem(1, 'A', 'One', 1200), problem(2, 'B', 'Two', 1200)]],
    [1600, [problem(3, 'C', 'Three', 1600)]],
  ]);

  const selected = selectNew([1200, 1600, 1200], pool);
  assert.deepEqual(selected.map((item) => item.name), ['Two', 'Three', 'One']);
  assert.throws(() => selectNew([1200], pool), PoolExhaustedError);
});

test('repair replaces only newly banned problems', () => {
  const current = [problem(1, 'A', 'One', 1200), problem(2, 'B', 'Two', 1600)];
  const pool = new Map([[1200, [problem(3, 'C', 'Replacement', 1200)]]]);

  const repaired = repair(current, new Set(['one']), pool);
  assert.equal(repaired[0].changed, true);
  assert.equal(repaired[0].new.name, 'Replacement');
  assert.equal(repaired[1].changed, false);
  assert.equal(repaired[1].new.name, 'Two');
});

test('participants are merged case-insensitively, ignoring unwanted handles', () => {
  const participants = mergeParticipants({
    groupMembers: ['Alice', 'bob', 'ALICE'],
    extraHandles: ['carol', '@Bob'],
    ignoreHandles: ['Carol', 'nobody'],
  });

  assert.deepEqual(participants, ['Alice', 'bob']);
});

test('title templates expand n, date, group and handle', () => {
  const date = new Date('2026-09-11T12:00:00Z');
  assert.equal(formatDate(date), '11 Sept 2026');
  assert.equal(
    formatTitle('Chole_Bhature ({n}) - {date} [{group}/{handle}]', {
      n: 2,
      date,
      group: 'chole_bhature',
      handle: 'bharatSati',
    }),
    'Chole_Bhature (2) - 11 Sept 2026 [chole_bhature/bharatSati]',
  );
});

function fakeMashupPage(posts, { saveResponse } = {}) {
  return {
    locator() {
      return { first() { return { inputValue: async () => 'csrf-token' }; } };
    },
    async evaluate(_fn, payload) {
      posts.push(payload);
      if (payload.action === 'problemQuery') {
        return {
          status: 200,
          body: { success: 'true', problems: [{ id: `id-${payload.problemQuery}` }] },
        };
      }
      return {
        status: 200,
        body: saveResponse ?? { success: 'true', newMashupContestId: 123456 },
      };
    },
  };
}

test('createMashup queries problems then saves with the expected payload', async () => {
  const posts = [];
  const result = await createMashup(fakeMashupPage(posts), {
    title: 'My Mashup',
    durationMinutes: 120,
    problems: [
      { contestId: 1000, index: 'A', name: 'One' },
      { contestId: 1001, index: 'B', name: 'Two' },
    ],
  });

  assert.equal(result.contestId, '123456');
  assert.deepEqual(posts[0], {
    action: 'problemQuery',
    problemQuery: '1000A',
    previouslyAddedProblemCount: '0',
    csrf_token: 'csrf-token',
  });
  assert.deepEqual(posts[1], {
    action: 'problemQuery',
    problemQuery: '1001B',
    previouslyAddedProblemCount: '1',
    csrf_token: 'csrf-token',
  });

  const save = posts[2];
  assert.equal(save.action, 'saveMashup');
  assert.equal(save.isCloneContest, 'false');
  assert.equal(save.contestName, 'My Mashup');
  assert.equal(save.contestDuration, '120');
  assert.deepEqual(JSON.parse(save.problemsJson), [
    { id: 'id-1000A', index: 'A' },
    { id: 'id-1001B', index: 'B' },
  ]);
});

test('createMashup creates an empty mashup without querying problems', async () => {
  const posts = [];
  const result = await createMashup(fakeMashupPage(posts), {
    title: 'Empty Mashup',
    durationMinutes: 120,
    problems: [],
  });

  assert.equal(result.contestId, '123456');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].action, 'saveMashup');
  assert.equal(posts[0].contestName, 'Empty Mashup');
  assert.equal(posts[0].problemsJson, '[]');
});

test('createMashup reports Codeforces refusals', async () => {
  const posts = [];
  await assert.rejects(
    createMashup(
      fakeMashupPage(posts, { saveResponse: { success: 'false', comment: 'bad title' } }),
      {
        title: 'X',
        durationMinutes: 60,
        problems: [{ contestId: 1, index: 'A', name: 'One' }],
      },
    ),
    /bad title/,
  );
});

test('queryMashupProblems fails on a problem Codeforces cannot find', async () => {
  const fakePage = {
    locator() {
      return { first() { return { inputValue: async () => 'csrf' }; } };
    },
    async evaluate() {
      return { status: 200, body: { success: 'true', problems: [] } };
    },
  };

  await assert.rejects(
    queryMashupProblems(fakePage, [{ contestId: 9999, index: 'Z', name: 'Missing' }]),
    /could not find problem 9999Z/,
  );
});
