import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_CONFIG,
  identityChanged,
  normalizeGroupCode,
  normalizeHandle,
  validateConfig,
} from '../src/config/settings.js';

test('default config is valid', () => {
  assert.deepEqual(validateConfig(structuredClone(DEFAULT_CONFIG)), []);
});

test('problemCount must match ratings.length', () => {
  const config = { ...structuredClone(DEFAULT_CONFIG), problemCount: 4 };
  assert.match(validateConfig(config).join('\n'), /problemCount must equal ratings\.length/);
});

test('ratings must be multiples of 100 between 800 and 3500', () => {
  const config = { ...structuredClone(DEFAULT_CONFIG), problemCount: 2, ratings: [1250, 3600] };
  const errors = validateConfig(config).join('\n');
  assert.match(errors, /invalid rating 1250/);
  assert.match(errors, /invalid rating 3600/);
});

test('participantSource is restricted to known values', () => {
  const config = { ...structuredClone(DEFAULT_CONFIG), participantSource: 'everyone' };
  assert.match(validateConfig(config).join('\n'), /participantSource/);
});

test('mashup.startTime must be a valid 24-hour time', () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.mashup.startTime = '11 pm';
  assert.match(validateConfig(config).join('\n'), /startTime must be HH:MM/);
});

test('shuffleRatings must be a boolean', () => {
  const config = { ...structuredClone(DEFAULT_CONFIG), shuffleRatings: 'yes' };
  assert.match(validateConfig(config).join('\n'), /shuffleRatings must be true or false/);
});

test('check.contest and check.fillMissing are validated', () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.check = { contest: 123, fillMissing: 'yes' };
  const errors = validateConfig(config).join('\n');
  assert.match(errors, /check.contest must be a string/);
  assert.match(errors, /check.fillMissing must be true or false/);
});

test('AI uses groq with gemini fallback', () => {
  const config = structuredClone(DEFAULT_CONFIG);
  config.ai.enabled = true;
  assert.deepEqual(validateConfig(config), []);

  config.ai.fallbackProvider = 'anthropic';
  assert.match(validateConfig(config).join('\n'), /fallbackProvider must be "gemini"/);
});

test('handles and group codes are normalised', () => {
  assert.equal(normalizeHandle('  @Tourist '), 'Tourist');
  assert.equal(normalizeHandle('https://codeforces.com/profile/Benq'), 'Benq');
  assert.equal(normalizeGroupCode('https://codeforces.com/group/AbCdEf1234/'), 'AbCdEf1234');
  assert.equal(normalizeGroupCode(' AbCdEf1234 '), 'AbCdEf1234');
});

test('identity changes only when the account or group really differs', () => {
  const verified = { handle: 'bharatSati', groupCode: '3VfsRQbsMi' };

  assert.equal(identityChanged({ ...verified }, verified), false);
  assert.equal(identityChanged({ handle: 'BHARATSATI', groupCode: '3VfsRQbsMi' }, verified), false);
  assert.equal(identityChanged({ handle: 'someoneElse', groupCode: '3VfsRQbsMi' }, verified), true);
  assert.equal(identityChanged({ handle: 'bharatSati', groupCode: 'OtherGroup' }, verified), true);
  assert.equal(identityChanged(verified, null), false);
});
