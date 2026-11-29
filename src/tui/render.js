import chalk from 'chalk';
import ora from 'ora';

export function createSpinner(text) {
  return ora({ text, stream: process.stderr });
}

export function success(message) {
  console.log(`  ${chalk.green('✔')} ${message}`);
}

export function warn(message) {
  console.log(`  ${chalk.yellow('!')} ${message}`);
}

export function fail(message) {
  console.log(`  ${chalk.red('✖')} ${message}`);
}

export function info(message) {
  console.log(chalk.dim(`  ${message}`));
}
