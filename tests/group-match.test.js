import assert from 'node:assert/strict';
import test from 'node:test';

import { findGroupMatch, foldGroupName } from '../src/browser/session.js';

const GROUPS = [
  { code: 'JNvkhXfsWd', name: 'Kèm Nam' },
  { code: 'AbCd1234', name: 'Chole Bhature' },
  { code: 'QwEr5678', name: 'Another Group' },
];

test('group names fold punctuation and case', () => {
  assert.equal(foldGroupName('Chole Bhature'), 'cholebhature');
  assert.equal(foldGroupName('chole_bhature'), 'cholebhature');
  assert.equal(foldGroupName('  Chole-Bhature  '), 'cholebhature');
  assert.equal(foldGroupName('Kèm Nam'), 'kemnam');
});

test('groups match by exact code, ignoring case', () => {
  assert.deepEqual(findGroupMatch(GROUPS, 'abcd1234'), { code: 'AbCd1234', name: 'Chole Bhature' });
});

test('groups match by name even when the user typed an underscore', () => {
  assert.deepEqual(findGroupMatch(GROUPS, 'chole_bhature'), {
    code: 'AbCd1234',
    name: 'Chole Bhature',
  });
});

test('an exact code wins over a group whose name matches', () => {
  const groups = [
    { code: 'QwEr5678', name: 'Chole Bhature' },
    { code: 'chole_bhature', name: 'Other Group' },
  ];
  assert.deepEqual(findGroupMatch(groups, 'chole_bhature'), {
    code: 'chole_bhature',
    name: 'Other Group',
  });
});

test('unknown groups do not match', () => {
  assert.equal(findGroupMatch(GROUPS, 'not-a-real-group'), null);
  assert.equal(findGroupMatch([], 'chole_bhature'), null);
});
