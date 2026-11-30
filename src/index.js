#!/usr/bin/env node

import 'dotenv/config';
import { input, select } from '@inquirer/prompts';
import chalk from 'chalk';

import { loadConfig, normalizeGroupCode, normalizeHandle, saveConfig, validateConfig } from './config/settings.js';
import { ensureCorrectAccount, ensureGroupAccess, openSession } from './browser/session.js';
import { createSpinner, fail, info, success, warn } from './tui/render.js';
import { runCreate } from './workflows/create.js';
import { runCheck } from './workflows/check.js';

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

const MENU_CHOICES = [
  { name: 'Create mashup', value: 'create' },
  { name: 'Check a mashup', value: 'check' },
  { name: 'Analyse a mashup (AI)', value: 'analyse' },
  { name: 'Settings', value: 'settings' },
  { name: 'Exit', value: 'exit' },
];

function printBanner() {
  console.log(chalk.bold.cyan('\n  Dajyu: CF Mashup Manager'));
}

/** Ask for handle/groupCode on first run and persist them. */
async function ensureIdentity(config) {
  let changed = false;

  if (!config.handle) {
    config.handle = normalizeHandle(
      await input({
        message: 'Your Codeforces handle:',
        validate: (value) => (value.trim() ? true : 'Handle is required'),
      }),
    );
    changed = true;
  }

  if (!config.groupCode) {
    config.groupCode = normalizeGroupCode(
      await input({
        message: 'Group code (or group URL):',
        validate: (value) => (value.trim() ? true : 'Group code is required'),
      }),
    );
    changed = true;
  }

  if (changed) {
    await saveConfig(config);
    info('Saved to ~/.dajyu/config.json');
  }
}

/** Launch the browser and verify account + group manager access. */
async function startup(config) {
  const spinner = createSpinner('Opening Codeforces...');
  spinner.start();

  let session;
  try {
    session = await openSession();
    spinner.succeed(`Browser ready (${session.browserLabel})`);
    if (session.browserWarning) warn(session.browserWarning);
  } catch (error) {
    spinner.fail('Could not open the browser');
    throw error;
  }

  try {
    const handle = await ensureCorrectAccount(session.page, config.handle);
    session.page = session.context.pages().find((candidate) => !candidate.isClosed()) ?? session.page;
    success(`Logged in as ${chalk.bold(handle)}`);

    let lookupStarted = false;
    const access = await ensureGroupAccess(session.page, config.groupCode, {
      handle: config.handle,
      onResolve: (pageNumber) => {
        if (lookupStarted || pageNumber !== 1) return;
        lookupStarted = true;
        info(`Could not open "${config.groupCode}" directly — searching groups by name...`);
      },
    });
    session.page = access.page;

    if (access.code !== config.groupCode) {
      config.groupCode = access.code;
      await saveConfig(config);
      info(`Resolved "${access.name}" to group code ${chalk.bold(access.code)} and saved it.`);
    }

    success(`Manager access to group ${chalk.bold(access.code)}`);
  } catch (error) {
    await session.context.close();
    throw error;
  }

  return session;
}

function notImplemented(feature) {
  console.log(chalk.yellow(`\n  "${feature}" is not implemented yet.\n`));
}

async function main() {
  printBanner();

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
    fail('Invalid configuration:');
    for (const error of errors) console.log(chalk.dim(`    - ${error}`));
    info('Edit the values in .env (or ~/.dajyu/config.json) and run again.');
    process.exit(1);
  }

  const session = await startup(config);
  activeContext = session.context;
  let activePage = session.page;

  try {
    for (;;) {
      const action = await select({
        message: 'What do you want to do?',
        choices: MENU_CHOICES,
      });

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
            if (error.name === 'ExitPromptError' || error.name === 'SessionError') throw error;
            fail(error.message);
            console.log();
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
            if (error.name === 'ExitPromptError' || error.name === 'SessionError') throw error;
            fail(error.message);
            console.log();
          }
          break;
        case 'analyse':
          notImplemented('Analyse a mashup (AI)');
          break;
        case 'settings':
          notImplemented('Settings');
          break;
      }
    }
  } finally {
    await session.context.close();
    activeContext = null;
  }

  console.log(chalk.dim('\n  Bye.\n'));
}

main().catch(async (error) => {
  if (error.name === 'ExitPromptError') {
    await activeContext?.close();
    console.log(chalk.dim('\n  Bye.\n'));
    process.exit(0);
  }

  if (error.name === 'SessionError') {
    fail(error.message);
    console.log();
    process.exit(1);
  }

  console.error(chalk.red(`\n  Error: ${error.message}\n`));
  process.exit(1);
});
