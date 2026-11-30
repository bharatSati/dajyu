import { select } from '@inquirer/prompts';
import chalk from 'chalk';

import { addContestToGroup, listGroupContests, scheduleGroupContest } from '../browser/group.js';
import { createMashup, openMashupCreator } from '../browser/mashup.js';
import { formatStartDay, formatStartTime, nextStartAt } from '../core/schedule.js';
import { formatTitle } from '../core/title.js';
import { createSpinner, info, success, warn } from '../tui/render.js';

/**
 * Full Create Mashup workflow.
 *
 * A mashup is created empty (no problems) so it is cheap and fast. It is then
 * added to the group and scheduled at the configured local time (23:00 by
 * default). Returns `{ page, contestId, title, url }` and `null` on cancel.
 *
 * The owner-only `banned`-hash selection code still lives in `core/` for the
 * upcoming Check flow, but Create no longer needs it.
 */
export async function runCreate({ page, config, handle }) {
  const spinner = createSpinner('Preparing mashup...');
  try {
    return await createMashupFlow({ page, config, handle, spinner });
  } finally {
    spinner.stop();
  }
}

async function createMashupFlow({ page, config, handle, spinner }) {
  const owner = (handle ?? config.handle ?? '').trim();
  if (!owner) {
    throw new Error('No Codeforces handle configured. Set DAJYU_HANDLE in .env.');
  }

  // The next {n} comes from the number of contests already in the group.
  spinner.start('Reading existing group contests...');
  const listing = await listGroupContests(page, config.groupCode);
  page = listing.page;
  spinner.succeed(`Group has ${listing.contests.length} contest(s)`);

  const startAt = nextStartAt(new Date(), config.mashup.startTime);
  const title = formatTitle(config.mashup.titleTemplate, {
    n: listing.contests.length + 1,
    date: startAt,
    group: config.groupCode,
    handle: owner,
  });

  const startDay = formatStartDay(startAt);
  const startTime = formatStartTime(startAt);

  console.log();
  info(`Creating as: ${chalk.bold(owner)}`);
  info(`Title:      ${chalk.bold(title)}`);
  info(`Duration:   ${config.mashup.durationMinutes} minutes`);
  info(`Starts:     ${startDay} ${startTime} (local time)`);
  info(`Group:      ${config.groupCode}`);
  console.log();

  const action = await select({
    message: 'Create this mashup, add it to the group and schedule it?',
    choices: [
      { name: 'Create and schedule', value: 'create' },
      { name: 'Cancel', value: 'cancel' },
    ],
  });
  if (action === 'cancel') return null;

  spinner.start('Opening Gym → Create Mashup Contest...');
  page = await openMashupCreator(page);
  spinner.succeed('Mashup creator opened');

  spinner.start('Creating the mashup (without problems)...');
  const created = await createMashup(page, {
    title,
    durationMinutes: config.mashup.durationMinutes,
    problems: [],
  });
  page = created.page;
  spinner.succeed(`Mashup created (contest ${chalk.bold(created.contestId)})`);

  spinner.start(`Adding contest ${created.contestId} to group ${config.groupCode}...`);
  let added;
  try {
    added = await addContestToGroup(page, config.groupCode, created.contestId);
    page = added.page;
    spinner.succeed(`Added to group: ${added.contest.title.split(/\s+Enter/)[0]}`);
  } catch (error) {
    throw new Error(
      `Mashup ${created.contestId} was created but could not be added to group "${config.groupCode}": ` +
        `${error.message} Gym link: https://codeforces.com/gym/${created.contestId}`,
    );
  }

  spinner.start(`Scheduling the start at ${startDay} ${startTime}...`);
  try {
    const scheduled = await scheduleGroupContest(page, config.groupCode, created.contestId, startAt);
    page = scheduled.page;
    spinner.succeed(`Scheduled to start at ${scheduled.startDay} ${scheduled.startTime} (local time)`);
  } catch (error) {
    // The contest exists and is already in the group, so still give the link.
    spinner.warn(`Created and added, but could not set the start time: ${error.message}`);
  }

  const url = `https://codeforces.com/group/${config.groupCode}/contest/${created.contestId}`;
  console.log();
  success(`Mashup "${title}" is ready`);
  info(url);
  info('Share this link with the group.');
  console.log();

  return { page, contestId: created.contestId, title, url, startAt };
}
