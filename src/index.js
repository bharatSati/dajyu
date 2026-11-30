#!/usr/bin/env node

import 'dotenv/config';
import chalk from 'chalk';

import {
  identityChanged,
  loadConfig,
  normalizeGroupCode,
  normalizeHandle,
  saveConfig,
  validateConfig,
} from './config/settings.js';
import { ensureCorrectAccount, ensureGroupAccess, openSession } from './browser/session.js';
import { askInput, askSelect, isBackError } from './tui/prompts.js';
import {
  createSpinner,
  info,
  showBanner,
  showContext,
  showErrorPanel,
  showNotice,
  showSection,
  success,
  warn,
} from './tui/render.js';
import { style } from './tui/theme.js';
import { runCheck } from './workflows/check.js';
import { runCreate } from './workflows/create.js';
import { runSettings } from './workflows/settings.js';

let activeContext = null;
let shuttingDown = false;

async function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await activeContext?.close();
  } catch {
    // Best effort: never block exit on a browser that is already gone.
  }
  process.exit(code);
}

process.on('SIGINT', () => void shutdown(130));
process.on('SIGTERM', () => void shutdown(143));

function menuChoices(restartRequired) {
  const choices = [
    {
      name: `${style.brand('+')}  Create a mashup`,
      value: 'create',
      description: 'Build an empty mashup, add it to the group and schedule it',
    },
    {
      name: `${style.brand('✓')}  Check a mashup`,
      value: 'check',
      description: 'Ban solved problems and refill every slot fairly',
    },
    {
      name: `${style.muted('◇')}  Analyse a mashup (AI)`,
      value: 'analyse',
      description: 'Difficulty and tag review — coming soon',
    },
    {
      name: `${style.muted('◇')}  Settings`,
      value: 'settings',
      description: 'Edit the defaults written to .env',
    },
    {
      name: restartRequired ? `${style.brand('✕')}  Exit and restart` : `${style.faint('✕')}  Exit`,
      value: 'exit',
      description: restartRequired
        ? 'Quit now and run Dajyu again to verify the new account and group'
        : 'Close the browser and quit',
    },
  ];

  if (restartRequired) {
    for (const choice of choices.slice(0, 2)) {
      choice.disabled = 'restart required';
      choice.description = 'Exit and run Dajyu again to use the new account or group';
    }
  }

  return choices;
}

/** Ask for handle/groupCode on first run and persist them. */
async function ensureIdentity(config) {
  let changed = false;

  if (!config.handle || !config.groupCode) {
    showSection('Setup', 'first run');
  }

  if (!config.handle) {
    config.handle = normalizeHandle(
      await askInput({
        message: 'Your Codeforces handle:',
        allowBack: false,
        validate: (value) => (value.trim() ? true : 'Handle is required'),
      }),
    );
    changed = true;
  }

  if (!config.groupCode) {
    config.groupCode = normalizeGroupCode(
      await askInput({
        message: 'Group code (or group URL):',
        allowBack: false,
        validate: (value) => (value.trim() ? true : 'Group code is required'),
      }),
    );
    changed = true;
  }

  if (changed) {
    await saveConfig(config);
    success(`Saved to ${style.muted('~/.dajyu/config.json')}`);
  }
}

/** Launch the browser and verify account + group manager access. */
async function startup(config) {
  const spinner = createSpinner('Opening Codeforces...');
  spinner.start();

  let session;
  try {
    session = await openSession();
    spinner.succeed(`Browser ready ${style.muted(`(${session.browserLabel})`)}`);
    if (session.browserWarning) warn(session.browserWarning);
  } catch (error) {
    spinner.fail('Could not open the browser');
    throw error;
  }

  try {
    spinner.start('Checking the Codeforces account...');
    const handle = await ensureCorrectAccount(session.page, config.handle);
    session.page = session.context.pages().find((candidate) => !candidate.isClosed()) ?? session.page;
    spinner.succeed(`Signed in as ${chalk.bold(handle)}`);

    spinner.start('Opening the group...');
    let lookupStarted = false;
    const access = await ensureGroupAccess(session.page, config.groupCode, {
      handle: config.handle,
      onResolve: (pageNumber) => {
        if (lookupStarted || pageNumber !== 1) return;
        lookupStarted = true;
        spinner.start(`Group code not found — searching for "${config.groupCode}"...`);
      },
    });
    session.page = access.page;
    session.group = access;
    session.handle = handle;

    if (access.code !== config.groupCode) {
      config.groupCode = access.code;
      await saveConfig(config);
    }

    spinner.succeed(`Manager access to ${chalk.bold(access.name || access.code)}`);
  } catch (error) {
    await session.context.close();
    throw error;
  }

  return session;
}

async function main() {
  showBanner();

  const { config, exists } = await loadConfig();
  if (!exists) {
    await saveConfig(config);
    info('Created default config at ~/.dajyu/config.json');
  }

  config.handle = normalizeHandle(config.handle);
  config.groupCode = normalizeGroupCode(config.groupCode);
  await ensureIdentity(config);

  const errors = validateConfig(config);
  if (errors.length > 0) {
    showErrorPanel('Invalid configuration', errors);
    info('Edit the values in .env (or ~/.dajyu/config.json) and run again.');
    process.exit(1);
  }

  const session = await startup(config);
  activeContext = session.context;
  let activePage = session.page;

  // The browser session is verified once at startup. Any later account/group
  // change needs a restart because the page and permissions are already bound.
  const verifiedIdentity = { handle: config.handle, groupCode: config.groupCode };
  let restartNoticeShown = false;

  showContext({
    handle: config.handle,
    groupName: session.group?.name,
    groupCode: session.group?.code ?? config.groupCode,
    browser: session.browserLabel,
  });

  try {
    for (;;) {
      const restartRequired = identityChanged(config, verifiedIdentity);

      showSection('Main menu', restartRequired ? 'restart required' : 'choose an action');
      const action = await askSelect({
        message: 'What do you want to do?',
        choices: menuChoices(restartRequired),
        default: restartRequired ? 'settings' : 'create',
        allowBack: false,
      });

      if ((action === 'create' || action === 'check') && restartRequired) {
        showNotice(
          'Restart required',
          'Exit and run Dajyu again so the new account and group can be verified.',
        );
        continue;
      }

      if (action === 'exit') break;

      switch (action) {
        case 'create': {
          try {
            const result = await runCreate({
              page: activePage,
              config,
              handle: config.handle,
            });
            if (result?.page) activePage = result.page;
          } catch (error) {
            if (isBackError(error)) break;
            if (error.name === 'ExitPromptError' || error.name === 'SessionError') throw error;
            showErrorPanel('Create did not finish', String(error.message).split('\n'));
          }
          break;
        }
        case 'check':
          try {
            const result = await runCheck({
              page: activePage,
              config,
            });
            if (result?.page) activePage = result.page;
          } catch (error) {
            if (isBackError(error)) break;
            if (error.name === 'ExitPromptError' || error.name === 'SessionError') throw error;
            showErrorPanel('Check did not finish', String(error.message).split('\n'));
          }
          break;
        case 'analyse':
          showNotice(
            'AI analysis is coming soon',
            'Check already builds the fair problem set. AI difficulty and tag review will be added here.',
          );
          break;
        case 'settings': {
          try {
            const result = await runSettings({
              config,
              verifiedIdentity,
              page: activePage,
            });
            if (result?.page) activePage = result.page;
            if (result?.restartRequired) {
              if (!restartNoticeShown) {
                restartNoticeShown = true;
                showNotice(
                  'Restart required',
                  'Account or group changed. Exit and run Dajyu again to verify the new session; Create and Check stay locked until then.',
                );
              }
            } else {
              restartNoticeShown = false;
            }
          } catch (error) {
            if (isBackError(error)) break;
            if (error.name === 'ExitPromptError' || error.name === 'SessionError') throw error;
            showErrorPanel('Settings did not finish', String(error.message).split('\n'));
          }
          break;
        }
      }
    }
  } finally {
    await session.context.close();
    activeContext = null;
  }

  console.log(style.muted('\n  Goodbye.\n'));
}

main().catch(async (error) => {
  if (error.name === 'ExitPromptError') {
    await activeContext?.close();
    console.log(style.muted('\n  Goodbye.\n'));
    process.exit(0);
  }

  if (error.name === 'SessionError') {
    showErrorPanel('Could not start Dajyu', String(error.message).split('\n'));
    process.exit(1);
  }

  showErrorPanel('Unexpected error', String(error.message).split('\n'));
  process.exit(1);
});
