import { input, select } from '@inquirer/prompts';
import chalk from 'chalk';

import { cf } from '../api/codeforces.js';
import {
  addProblemsToContest,
  deleteContestProblems,
  readContestProblems,
  readContestRegistrants,
  readProblemSourceCode,
} from '../browser/contest.js';
import { getGroupMembers, listGroupContests } from '../browser/group.js';
import { bannedCount, bannedRating, buildBanned } from '../core/banned.js';
import {
  buildProblemLookups,
  cleanContestTitle,
  hasStarted,
  matchProblemSource,
  parseContestStart,
  planCheck,
} from '../core/check.js';
import { problemKey } from '../core/keys.js';
import { mergeParticipants } from '../core/participants.js';
import { buildPool, shuffle } from '../core/pool.js';
import { createSpinner, info, success, warn } from '../tui/render.js';

function pickContest(contests, selector) {
  const query = String(selector ?? '').trim();
  if (!query) return contests[0];

  if (/^\d+$/.test(query)) {
    const byId = contests.find((contest) => contest.contestId === query);
    if (!byId) {
      throw new Error(`Contest ${query} is not in this group. Available: ${contests.map((c) => c.contestId).join(', ')}.`);
    }
    return byId;
  }

  const needle = query.toLowerCase();
  const matches = contests.filter((contest) => cleanContestTitle(contest.title).toLowerCase().includes(needle));

  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    throw new Error(
      `No group contest matches "${query}". Available:\n${contests
        .map((contest) => `  - ${contest.contestId}: ${cleanContestTitle(contest.title)}`)
        .join('\n')}`,
    );
  }

  throw new Error(
    `"${query}" matches ${matches.length} contests. Use the contest id instead:\n${matches
      .map((contest) => `  - ${contest.contestId}: ${cleanContestTitle(contest.title)}`)
      .join('\n')}`,
  );
}

/**
 * Attach the rating/tags of the original problemset problem to each entry.
 *
 * Identity is the exact source code first. A unique title is accepted as a
 * fallback, but a title shared by several problems must be resolved through the
 * editor (which exposes the original `problemQuery`); otherwise a duplicate
 * title could receive another copy's rating.
 */
async function withRatings(page, current, problemset, banned, onResolve) {
  const lookups = buildProblemLookups(problemset);
  const unknown = [];
  const ambiguous = [];
  const resolved = [];

  for (const problem of current) {
    const match = matchProblemSource(problem, lookups);
    let original = match.original;

    if (
      !original &&
      problem.editHref &&
      (match.reason === 'ambiguous' || match.reason === 'missing')
    ) {
      onResolve?.(problem);
      const source = await readProblemSourceCode(page, problem.editHref);
      page = source.page;
      if (source.code) original = lookups.byCode.get(source.code) ?? null;
    }

    if (!original && match.reason === 'ambiguous') ambiguous.push(problem);

    const rating = original?.rating ?? bannedRating(banned, problem) ?? null;
    if (!rating) unknown.push(problem);

    resolved.push({
      ...problem,
      rating,
      tags: original?.tags ?? [],
      sourceContestId: original?.contestId ?? problem.sourceContestId ?? null,
      sourceIndex: original?.index ?? problem.sourceIndex ?? null,
    });
  }

  if (ambiguous.length > 0) {
    throw new Error(
      'These problems share a title with more than one Codeforces problem, and their ' +
        'exact source could not be read:\n' +
        ambiguous.map((problem) => `  - ${problem.index}: ${problem.name}`).join('\n') +
        '\nRemove them manually, then run Check again.',
    );
  }

  if (unknown.length > 0) {
    throw new Error(
      'Could not determine the rating of these problems, so they cannot be replaced fairly:\n' +
        unknown.map((problem) => `  - ${problem.index}: ${problem.name}`).join('\n') +
        '\nRemove them manually, then run Check again.',
    );
  }

  return { page, problems: resolved };
}

function printPlan({ contest, plan, currentCount, targetCount, participants, bannedCount }) {
  console.log();
  info(`Contest:      ${chalk.bold(cleanContestTitle(contest.title))} (${contest.contestId})`);
  info(`Starts:       ${contest.startTime}`);
  info(`Participants: ${participants}`);
  info(`Ban hash:     ${bannedCount} solved problem(s)`);
  info(`Problems:     ${currentCount} now, target ${targetCount}`);
  console.log();

  for (const problem of plan.keep) {
    console.log(
      `  ${chalk.dim('KEEP   ')} ${chalk.bold(problem.index.padEnd(2))} ${problem.name} ${chalk.dim(`[${problem.rating}]`)}`,
    );
  }

  for (const entry of plan.replace) {
    console.log(
      `  ${chalk.yellow('REPLACE')} ${chalk.bold(entry.old.index.padEnd(2))} ${entry.old.name} ${chalk.dim(`[${entry.old.rating}]`)}`,
    );
    console.log(
      `          ${chalk.green('->')} ${entry.new.name} ${chalk.dim(`[${entry.new.rating}]`)}`,
    );
  }

  for (const problem of plan.fill) {
    console.log(
      `  ${chalk.green('ADD    ')} ${chalk.bold('- ')}  ${problem.name} ${chalk.dim(`[${problem.rating}]`)}`,
    );
  }

  console.log();

  if (plan.replace.length === 0 && plan.fill.length === 0) {
    success('This mashup is already fair and complete — nothing to change.');
  }
}

/**
 * Full Check workflow.
 *
 * 1. Pick the latest group contest (or the one configured in .env).
 * 2. Read its registrants plus the creator and build the ban hash from their
 *    solves. The creator is always included because a manager usually does not
 *    appear in the registrants list.
 * 3. Replace every problem somebody solved with an unsolved problem of the
 *    same rating.
 * 4. Fill up to the intended problem count with distinct ratings.
 * 5. Apply after confirmation and verify the final list.
 */
export async function runCheck({ page, config }) {
  const spinner = createSpinner('Preparing Check...');
  try {
    return await checkFlow({ page, config, spinner });
  } finally {
    spinner.stop();
  }
}

async function checkFlow({ page, config, spinner }) {
  spinner.start('Reading group contests...');
  const listing = await listGroupContests(page, config.groupCode);
  page = listing.page;

  if (listing.contests.length === 0) {
    throw new Error(`Group "${config.groupCode}" has no contests to check.`);
  }
  spinner.succeed(`Group has ${listing.contests.length} contest(s)`);

  let selector = config.check.contest;
  if (!selector) {
    selector = await input({
      message: `Contest id or name (Enter = latest "${cleanContestTitle(listing.contests[0].title)}"):`,
      default: '',
    });
  }

  const contest = pickContest(listing.contests, selector);
  const title = cleanContestTitle(contest.title);

  if (!parseContestStart(contest.startTime)) {
    throw new Error(
      `Could not read the start time of "${title}" (${contest.startTime || 'empty'}), ` +
        'so Dajyu will not modify it.',
    );
  }

  if (hasStarted(contest.startTime)) {
    throw new Error(
      `"${title}" already started (${contest.startTime}). Dajyu never modifies a live or finished contest.`,
    );
  }

  console.log();
  info(`Checking: ${chalk.bold(title)} (${contest.contestId})`);

  // 1. Participants come from the contest's registrants by default. The
  // creator is always added because a manager does not appear in that list.
  spinner.start('Reading participants...');
  let sourceHandles;
  if (config.participantSource === 'groupMembers') {
    const members = await getGroupMembers(page, config.groupCode);
    page = members.page;
    sourceHandles = members.handles;
  } else {
    const registrants = await readContestRegistrants(page, config.groupCode, contest.contestId);
    page = registrants.page;
    sourceHandles = registrants.registrants.map((entry) => entry.handle);
  }

  const participants = mergeParticipants({
    creatorHandle: config.handle,
    groupMembers: sourceHandles,
    extraHandles: config.extraHandles,
    ignoreHandles: config.ignoreHandles,
  });

  if (participants.length === 0) {
    spinner.warn('No participants found — the ban hash will be empty');
  } else {
    spinner.succeed(`Found ${participants.length} participant(s)`);
  }

  // 2. Ban every problem solved by any participant.
  const invalidHandles = [];
  const banned = await buildBanned(participants, cf, {
    onProgress: ({ handle, index, total }) => spinner.start(`Checking ${handle} (${index}/${total})...`),
    onInvalidHandle: (handle) => invalidHandles.push(handle),
  });
  spinner.succeed(`${bannedCount(banned)} solved problem(s) in the ban hash`);
  if (invalidHandles.length > 0) {
    warn(`Skipped unknown handle(s): ${invalidHandles.join(', ')}`);
  }

  // 3. The problemset is the clean pool every replacement comes from.
  spinner.start('Downloading the problem pool...');
  const data = await cf.problemsetProblems();
  const problemset = data.problems ?? [];
  spinner.succeed(`${problemset.length} problems available`);

  // 4. Read the contest's current problems and match them to their ratings.
  spinner.start('Reading the current problems...');
  const currentRead = await readContestProblems(page, config.groupCode, contest.contestId);
  page = currentRead.page;
  const rated = await withRatings(
    page,
    currentRead.problems,
    problemset,
    banned,
    (problem) => spinner.start(`Reading the source of ${problem.index} (duplicate title)...`),
  );
  page = rated.page;
  const current = rated.problems;
  spinner.succeed(`Contest has ${current.length} problem(s)`);

  // 5. Plan replacements and fills without touching Codeforces.
  spinner.start('Choosing replacements...');
  const desiredRatings = config.shuffleRatings ? shuffle([...config.ratings]) : [...config.ratings];
  const pool = buildPool(problemset, banned, {
    minContestId: config.minContestId,
    include: config.tags.include,
    exclude: config.tags.exclude,
  });

  const plan = planCheck({
    current,
    banned,
    pool,
    desiredRatings,
    problemCount: config.problemCount,
    fillMissing: config.check.fillMissing,
  });
  spinner.succeed('Plan ready');

  printPlan({
    contest,
    plan,
    currentCount: current.length,
    targetCount: config.problemCount,
    participants: participants.length,
    bannedCount: bannedCount(banned),
  });

  if (plan.replace.length === 0 && plan.fill.length === 0) {
    return { page, contestId: contest.contestId, title, changed: false };
  }

  const action = await select({
    message: 'Apply these changes?',
    choices: [
      { name: 'Apply', value: 'apply' },
      { name: 'Cancel', value: 'cancel' },
    ],
  });
  if (action === 'cancel') return null;

  // 6. Remove banned problems first so their letters become free again.
  if (plan.replace.length > 0) {
    spinner.start(`Removing ${plan.replace.length} banned problem(s)...`);
    const removed = await deleteContestProblems(
      page,
      config.groupCode,
      contest.contestId,
      plan.replace.map((entry) => entry.old),
    );
    page = removed.page;
    spinner.succeed(`Removed ${removed.deleted.length} problem(s)`);
  }

  // 7. Add replacements and any missing slots in one save.
  const additions = [...plan.replace.map((entry) => entry.new), ...plan.fill];
  if (additions.length > 0) {
    spinner.start(`Adding ${additions.length} problem(s)...`);
    const added = await addProblemsToContest(page, config.groupCode, contest.contestId, additions);
    page = added.page;
    spinner.succeed(`Added ${added.added.length} problem(s)`);
  }

  // 8. Read the contest back and make sure it matches the plan exactly.
  spinner.start('Verifying the final problem list...');
  const verified = await readContestProblems(page, config.groupCode, contest.contestId);
  page = verified.page;

  const expected = new Set(plan.expected.map(problemKey));
  const actual = new Set(verified.problems.map(problemKey));
  const missing = [...expected].filter((key) => !actual.has(key));
  const unexpected = [...actual].filter((key) => !expected.has(key));

  if (missing.length > 0 || unexpected.length > 0) {
    const detail = [
      missing.length > 0 ? `missing: ${missing.join(', ')}` : '',
      unexpected.length > 0 ? `unexpected: ${unexpected.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('; ');
    throw new Error(`Codeforces did not keep the planned problems (${detail}). Re-check the contest manually.`);
  }

  spinner.succeed(`Verified ${verified.problems.length} problem(s)`);

  const url = `https://codeforces.com/group/${config.groupCode}/contest/${contest.contestId}`;
  console.log();
  success(`"${title}" is fair and ready`);
  info(url);
  console.log();

  return { page, contestId: contest.contestId, title, changed: true, url };
}
