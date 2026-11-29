#!/usr/bin/env node

import 'dotenv/config';
import { select } from '@inquirer/prompts';
import chalk from 'chalk';

import { loadConfig, saveConfig } from './config/settings.js';

const MENU_CHOICES = [
  { name: 'Create mashup', value: 'create' },
  { name: 'Check upcoming mashups', value: 'check' },
  { name: 'Analyse a mashup (AI)', value: 'analyse' },
  { name: 'Settings', value: 'settings' },
  { name: 'Exit', value: 'exit' },
];

function printBanner() {
  console.log(chalk.bold.cyan('\n  Dajyu: CF Mashup Manager'));
}

function notImplemented(feature) {
  console.log(chalk.yellow(`\n  "${feature}" is not implemented yet.\n`));
}

async function main() {
  printBanner();

  const { config, exists } = await loadConfig();
  if (!exists) {
    await saveConfig(config);
    console.log(chalk.dim('  Created default config at ~/.dajyu/config.json'));
    console.log(chalk.dim('  Open Settings to set your handle and group code.'));
  }

  for (;;) {
    const action = await select({
      message: 'What do you want to do?',
      choices: MENU_CHOICES,
    });

    if (action === 'exit') break;

    switch (action) {
      case 'create':
        notImplemented('Create mashup');
        break;
      case 'check':
        notImplemented('Check upcoming mashups');
        break;
      case 'analyse':
        notImplemented('Analyse a mashup (AI)');
        break;
      case 'settings':
        notImplemented('Settings');
        break;
    }
  }

  console.log(chalk.dim('\n  Bye.\n'));
}

main().catch((error) => {
  if (error.name === 'ExitPromptError') {
    console.log(chalk.dim('\n  Bye.\n'));
    process.exit(0);
  }
  console.error(chalk.red(`\n  Error: ${error.message}\n`));
  process.exit(1);
});
