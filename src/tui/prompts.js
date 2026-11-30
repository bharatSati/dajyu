import { input, select } from '@inquirer/prompts';

import { promptTheme, style, symbols } from './theme.js';

/** Returned by a Back choice so callers can tell navigation apart from data. */
export const BACK = Symbol('dajyu.back');

/** Thrown when the user presses Esc to go back from a prompt. */
export class BackError extends Error {
  constructor(message = 'Back') {
    super(message);
    this.name = 'BackError';
  }
}

/** True when an error means "go back", not "something broke". */
export function isBackError(error) {
  return error?.name === 'BackError';
}

/** A consistent muted Back row for select menus. */
export function backChoice(label = 'Back', description) {
  const choice = {
    name: style.muted(`${symbols.arrow}  ${label}`),
    value: BACK,
  };
  if (description) choice.description = description;
  return choice;
}

async function withBack(run, allowBack) {
  if (!allowBack) return run(undefined);

  const controller = new AbortController();
  const onKeypress = (_input, key) => {
    if (key?.name === 'escape') {
      // Let the prompt finish handling this keypress before aborting it.
      queueMicrotask(() => controller.abort());
    }
  };

  process.stdin.on('keypress', onKeypress);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (error?.name === 'AbortPromptError') throw new BackError();
    throw error;
  } finally {
    process.stdin.removeListener('keypress', onKeypress);
  }
}

/** `select()` with Dajyu's theme, Esc-to-back and an optional Back row. */
export function askSelect(options) {
  const { allowBack = true, ...config } = options;
  return withBack(
    (signal) => select({ theme: promptTheme, pageSize: 7, ...config }, { signal }),
    allowBack,
  );
}

/** `input()` with Dajyu's theme and Esc-to-back. */
export function askInput(options) {
  const { allowBack = true, ...config } = options;
  return withBack(
    (signal) => input({ theme: promptTheme, ...config }, { signal }),
    allowBack,
  );
}
