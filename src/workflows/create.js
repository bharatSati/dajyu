import chalk from 'chalk';

import { addContestToGroup, listGroupContests, scheduleGroupContest } from '../browser/group.js';
import { createMashup, openMashupCreator } from '../browser/mashup.js';
import { formatStartDay, formatStartTime, nextStartAt } from '../core/schedule.js';
import { formatTitle } from '../core/title.js';
import { askSelect, BACK, backChoice, isBackError } from '../tui/prompts.js';
import {
  createSpinner,
  kv,
  showKeyValue,
  showNotice,
  showSection,
  showSuccessPanel,
} from '../tui/render.js';
import { style } from '../tui/theme.js';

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

  showSection('New mashup', 'create & schedule');
  showKeyValue([
    ['Owner', chalk.bold(owner)],
    ['Title', chalk.bold(title)],
    ['Group', config.groupCode],
    ['Duration', `${config.mashup.durationMinutes} minutes`],
    ['Starts', `${startDay} ${startTime} ${style.muted('local time')}`],
  ]);
  console.log();

  let action;
  try {
    action = await askSelect({
      message: 'Create this mashup, add it to the group and schedule it?',
      choices: [
        {
          name: `${style.accent('✦')}  Create and schedule`,
          value: 'create',
          description: 'Creates an empty mashup, then adds and schedules it',
        },
        backChoice('Back to main menu', 'Nothing will be created'),
      ],
    });
  } catch (error) {
    if (!isBackError(error)) throw error;
    showNotice('Back', 'Nothing was created.');
    return null;
  }

  if (action === BACK) {
    showNotice('Back', 'Nothing was created.');
    return null;
  }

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

  let scheduleNote = `${startDay} ${startTime} ${style.muted('local time')}`;
  spinner.start(`Scheduling the start at ${startDay} ${startTime}...`);
  try {
    const scheduled = await scheduleGroupContest(page, config.groupCode, created.contestId, startAt);
    page = scheduled.page;
    scheduleNote = `${scheduled.startDay} ${scheduled.startTime} ${style.muted('local time')}`;
    spinner.succeed(`Scheduled to start at ${scheduled.startDay} ${scheduled.startTime} (local time)`);
  } catch (error) {
    // The contest exists and is already in the group, so still give the link.
    spinner.warn(`Created and added, but could not set the start time: ${error.message}`);
    scheduleNote = `${style.warning('not scheduled')} ${style.muted('— set the start time manually')}`;
  }

  const url = `https://codeforces.com/group/${config.groupCode}/contest/${created.contestId}`;

  console.log();
  showSuccessPanel({
    heading: `"${title}" is ready`,
    detail: kv([
      ['Contest', chalk.bold(created.contestId)],
      ['Starts', scheduleNote],
      ['Problems', `${style.warning('0')} ${style.muted('— run Check to fill the slots')}`],
    ]),
    url,
  });

  return { page, contestId: created.contestId, title, url, startAt };
}
