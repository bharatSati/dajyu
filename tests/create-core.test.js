import assert from 'node:assert/strict';
import test from 'node:test';

import { createMashup, queryMashupProblems } from '../src/browser/mashup.js';
import { problemCode, problemKey, problemSourceCode } from '../src/core/keys.js';
import {
  addBanned,
  bannedCount,
  bannedRating,
  buildBanned,
  createBanned,
  isBanned,
} from '../src/core/banned.js';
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

test('problem identity is the normalised name plus the exact source code', () => {
  assert.equal(problemKey({ name: '  Two   Sum ' }), 'two sum');
  assert.equal(problemKey({ name: 'ＴＷＯ SUM' }), 'two sum');
  assert.equal(problemCode({ contestId: 2039, index: 'C1' }), '2039C1');
  assert.equal(problemCode({ name: 'missing ids' }), '');
  assert.equal(problemSourceCode({ contestId: 4, index: 'A' }), '4A');
  assert.equal(problemSourceCode({ sourceContestId: 2039, sourceIndex: 'C1' }), '2039C1');
  assert.equal(
    problemSourceCode({ sourceContestId: 7, sourceIndex: 'B', contestId: 9, index: 'A' }),
    '7B',
  );
});

test('solved problems are banned by their exact source code', async () => {
  const calls = [];
  const fakeCf = {
    async userStatus(handle) {
      calls.push(handle);
      return [
        {
          verdict: 'OK',
          problem: { contestId: 1001, index: 'A', name: 'Shared Name', rating: 1200 },
        },
        {
          verdict: 'WRONG_ANSWER',
          problem: { contestId: 1002, index: 'B', name: 'Other Problem', rating: 1200 },
        },
      ];
    },
  };

  const banned = await buildBanned(['alice', 'bob'], fakeCf);
  assert.deepEqual(calls, ['alice', 'bob']);
  assert.equal(bannedCount(banned), 1);
  assert.equal(
    isBanned(banned, { contestId: 1001, index: 'A', name: 'Shared Name', rating: 1200 }),
    true,
  );
  assert.equal(
    isBanned(banned, { contestId: 1002, index: 'B', name: 'Other Problem', rating: 1200 }),
    false,
  );
});

test('same-name problems are banned only when the rating also matches', async () => {
  const fakeCf = {
    async userStatus() {
      return [
        {
          verdict: 'OK',
          problem: { contestId: 1001, index: 'A', name: 'Shared Name', rating: 1200 },
        },
      ];
    },
  };

  const banned = await buildBanned(['alice'], fakeCf);

  // Div1/Div2 copy: same title and rating, different code.
  assert.equal(
    isBanned(banned, { contestId: 9000, index: 'B', name: 'Shared Name', rating: 1200 }),
    true,
  );
  // A different problem that only happens to share the title is not banned.
  assert.equal(
    isBanned(banned, { contestId: 9001, index: 'C', name: 'Shared Name', rating: 2400 }),
    false,
  );
  assert.equal(bannedRating(banned, { name: 'Shared Name' }), 1200);

  const multi = createBanned();
  addBanned(multi, { contestId: 1, index: 'A', name: 'Game', rating: 800 });
  addBanned(multi, { contestId: 2, index: 'B', name: 'Game', rating: 1000 });
  assert.equal(bannedRating(multi, { name: 'Game' }), null);
});

test('an unrated solve bans the title because its exact copy is unknown', () => {
  const banned = createBanned();
  addBanned(banned, { contestId: 5000, index: 'X', name: 'Mystery', rating: null });

  assert.equal(
    isBanned(banned, { contestId: 6000, index: 'A', name: 'Mystery', rating: 1500 }),
    true,
  );
  assert.equal(isBanned(banned, { name: 'Something Else', rating: 1500 }), false);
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
  assert.equal(bannedCount(banned), 1);
  assert.equal(isBanned(banned, { name: 'Shared Name' }), true);
});

test('pool filters ratings, old contests, tags and exact duplicates', () => {
  const banned = createBanned();
  addBanned(banned, { name: 'Other Problem', rating: 1200 });

  const pool = buildPool(problems, banned, {
    minContestId: 1000,
    include: [],
    exclude: ['interactive'],
  }, () => 0);

  // Same title, different codes: distinct problems stay available.
  const codes = [...pool.get(1200)].map((item) => problemCode(item)).sort();
  assert.deepEqual(codes, ['1000A', '1001A']);
  assert.equal(pool.has(900), false);
  assert.equal(pool.has(1600), true);
  assert.equal(passesFilters(problems[4], { exclude: ['interactive'] }), false);
  assert.equal(passesFilters(problems[5], {}), false);
});

test('a banned copy does not remove a same-title problem of another rating', () => {
  const banned = createBanned();
  addBanned(banned, { contestId: 1, index: 'A', name: 'Game', rating: 800 });

  const pool = buildPool(
    [problem(2, 'B', 'Game', 1000), problem(1, 'A', 'Game', 800)],
    banned,
    {},
    () => 0,
  );

  assert.equal(pool.has(800), false);
  assert.deepEqual(pool.get(1000).map((item) => problemCode(item)), ['2B']);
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
  const banned = createBanned();
  addBanned(banned, { name: 'One', rating: 1200 });

  const repaired = repair(current, banned, pool);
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

test('the creator is always part of the ban hash', () => {
  const participants = mergeParticipants({
    creatorHandle: '@bharatSati',
    groupMembers: ['Alice', 'BharatSati'],
    extraHandles: [],
    ignoreHandles: ['bharatSati'],
  });

  assert.deepEqual(participants, ['bharatSati', 'Alice']);
});

test('an empty creator does not add a phantom participant', () => {
  const participants = mergeParticipants({
    creatorHandle: '   ',
    groupMembers: ['alice'],
  });

  assert.deepEqual(participants, ['alice']);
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
