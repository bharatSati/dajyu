import assert from 'node:assert/strict';
import test from 'node:test';

import { BACK, BackError, backChoice, isBackError } from '../src/tui/prompts.js';

test('BackError is recognisable as navigation, not a failure', () => {
  assert.equal(isBackError(new BackError()), true);
  assert.equal(isBackError(new Error('boom')), false);
});

test('backChoice returns the shared BACK sentinel', () => {
  const choice = backChoice('Back to main menu', 'Nothing will change');
  assert.equal(choice.value, BACK);
  assert.match(choice.name, /Back to main menu/);
  assert.equal(choice.description, 'Nothing will change');
});
