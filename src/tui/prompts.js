import { input, select } from '@inquirer/prompts';

import { promptTheme } from './theme.js';

/** `select()` with Dajyu's theme applied. */
export function askSelect(options) {
  return select({ theme: promptTheme, pageSize: 7, ...options });
}

/** `input()` with Dajyu's theme applied. */
export function askInput(options) {
  return input({ theme: promptTheme, ...options });
}
