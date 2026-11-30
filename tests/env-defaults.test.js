import assert from 'node:assert/strict';
import test from 'node:test';

import { DEFAULT_CONFIG, applyEnvDefaults, validateConfig } from '../src/config/settings.js';

function baseConfig() {
  return structuredClone(DEFAULT_CONFIG);
}

test('.env values override the JSON config', () => {
  const config = applyEnvDefaults(baseConfig(), {
    DAJYU_HANDLE: '  @bharatSati ',
    DAJYU_GROUP: 'https://codeforces.com/group/3VfsRQbsMi/',
    DAJYU_PARTICIPANT_SOURCE: 'registrants',
    DAJYU_RATINGS: '1200, 1400',
    DAJYU_PROBLEM_COUNT: '2',
    DAJYU_INCLUDE_TAGS: 'dp, math',
    DAJYU_EXCLUDE_TAGS: '*special, interactive',
    DAJYU_MIN_CONTEST_ID: '800',
    DAJYU_EXTRA_HANDLES: 'a, @b',
    DAJYU_IGNORE_HANDLES: 'c',
    DAJYU_CHECK_CONTEST: '  Chole_Bhature (2) ',
    DAJYU_CHECK_FILL_MISSING: 'false',
    DAJYU_TITLE_TEMPLATE: 'Chole_Bhature ({n}) - {date}',
    DAJYU_DURATION_MINUTES: '90',
    DAJYU_START_TIME: '22:30',
    DAJYU_SHUFFLE_RATINGS: 'false',
    DAJYU_AI_ENABLED: 'true',
    DAJYU_AI_MODEL: 'openai/gpt-oss-120b',
    DAJYU_AI_FALLBACK_MODEL: 'gemini-3.8-flash',
  });

  assert.equal(config.handle, 'bharatSati');
  assert.equal(config.groupCode, '3VfsRQbsMi');
  assert.equal(config.participantSource, 'registrants');
  assert.deepEqual(config.ratings, [1200, 1400]);
  assert.equal(config.problemCount, 2);
  assert.deepEqual(config.tags.include, ['dp', 'math']);
  assert.deepEqual(config.tags.exclude, ['*special', 'interactive']);
  assert.equal(config.minContestId, 800);
  assert.deepEqual(config.extraHandles, ['a', 'b']);
  assert.deepEqual(config.ignoreHandles, ['c']);
  assert.equal(config.check.contest, 'Chole_Bhature (2)');
  assert.equal(config.check.fillMissing, false);
  assert.equal(config.mashup.titleTemplate, 'Chole_Bhature ({n}) - {date}');
  assert.equal(config.mashup.durationMinutes, 90);
  assert.equal(config.mashup.startTime, '22:30');
  assert.equal(config.shuffleRatings, false);
  assert.equal(config.ai.enabled, true);
  assert.equal(config.ai.model, 'openai/gpt-oss-120b');
  assert.deepEqual(validateConfig(config), []);
});

test('problem count follows the rating list when not set', () => {
  const config = applyEnvDefaults(baseConfig(), {
    DAJYU_RATINGS: '1200,1400,1600,1800',
  });
  assert.equal(config.problemCount, 4);
  assert.deepEqual(validateConfig(config), []);
});

test('empty .env values keep the built-in defaults', () => {
  const config = applyEnvDefaults(baseConfig(), {
    DAJYU_HANDLE: '',
    DAJYU_GROUP: '   ',
    DAJYU_RATINGS: '',
    DAJYU_PROBLEM_COUNT: '',
    DAJYU_DURATION_MINUTES: '',
    DAJYU_START_TIME: '',
    DAJYU_MIN_CONTEST_ID: '',
    DAJYU_CHECK_CONTEST: '',
    DAJYU_CHECK_FILL_MISSING: '',
  });

  assert.equal(config.handle, DEFAULT_CONFIG.handle);
  assert.equal(config.groupCode, DEFAULT_CONFIG.groupCode);
  assert.deepEqual(config.ratings, DEFAULT_CONFIG.ratings);
  assert.equal(config.problemCount, DEFAULT_CONFIG.problemCount);
  assert.equal(config.mashup.durationMinutes, DEFAULT_CONFIG.mashup.durationMinutes);
  assert.equal(config.mashup.startTime, DEFAULT_CONFIG.mashup.startTime);
  assert.equal(config.shuffleRatings, DEFAULT_CONFIG.shuffleRatings);
  assert.equal(config.minContestId, DEFAULT_CONFIG.minContestId);
  assert.equal(config.participantSource, 'registrants');
  assert.equal(config.check.contest, '');
  assert.equal(config.check.fillMissing, true);
});

test('an empty DAJYU_CHECK_CONTEST falls back to config.json', () => {
  const base = baseConfig();
  base.check = { contest: '737232', fillMissing: false };

  const config = applyEnvDefaults(base, { DAJYU_CHECK_CONTEST: '   ' });

  assert.equal(config.check.contest, '737232');
  assert.equal(config.check.fillMissing, false);
});

test('invalid env ratings are reported by validation', () => {
  const config = applyEnvDefaults(baseConfig(), {
    DAJYU_RATINGS: '1200,1250,1600',
  });
  const errors = validateConfig(config).join('\n');
  assert.match(errors, /invalid rating 1250/);
  assert.equal(config.problemCount, 3);
});
