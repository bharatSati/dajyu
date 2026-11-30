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
import { buildPool } from '../core/pool.js';
import { askSelect, BACK, backChoice, isBackError } from '../tui/prompts.js';
import {
  createSpinner,
  kv,
  showKeyValue,
  showNotice,
  showPlan,
  showSection,
  showStats,
  showSuccessPanel,
  warn,
} from '../tui/render.js';
import { style, symbols } from '../tui/theme.js';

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

  const now = new Date();
  const upcoming = listing.contests
    .filter((contest) => {
      const start = parseContestStart(contest.startTime);
      return start !== null && start > now;
    })
    // Newest first, regardless of how the group page orders its rows.
    .sort((a, b) => parseContestStart(b.startTime) - parseContestStart(a.startTime));

  const configured = String(config.check.contest ?? '').trim();
  let preferred = null;

  if (configured) {
    try {
      const candidate = pickContest(listing.contests, configured);
      preferred = upcoming.find((entry) => entry.contestId === candidate.contestId) ?? null;
      if (!preferred) {
        warn(
          `Configured contest "${cleanContestTitle(candidate.title)}" (${candidate.contestId}) is not upcoming — ` +
            'pick one below.',
        );
      }
    } catch (error) {
      warn(
        `Configured contest "${configured}" could not be used (${String(error.message).split('\n')[0]}) — ` +
          'pick one below.',
      );
    }
  }

  if (upcoming.length === 0) {
    throw new Error(
      `No upcoming contests in "${config.groupCode}" — every contest has already started. ` +
        'Create a new mashup first, then run Check.',
    );
  }

  // Always show the upcoming contests, newest first. The latest is selected by
  // default, so a single Enter checks the newest mashup.
  showSection('Select contest', `${upcoming.length} upcoming`);
  let picked;
  try {
    picked = await askSelect({
      message: 'Which contest do you want to check?',
      choices: [
        ...upcoming.map((entry) => ({
          name: `${style.accent(symbols.dot)}  ${chalk.bold(cleanContestTitle(entry.title))}  ${style.muted(
            `(${entry.contestId})`,
          )}`,
          short: cleanContestTitle(entry.title),
          value: entry.contestId,
          description: `Starts ${entry.startTime}`,
        })),
        backChoice('Back to main menu', 'Return without checking a contest'),
      ],
      default: (preferred ?? upcoming[0]).contestId,
    });
  } catch (error) {
    if (!isBackError(error)) throw error;
    showNotice('Back', 'No contest was checked.');
    return null;
  }

  if (picked === BACK) {
    showNotice('Back', 'No contest was checked.');
    return null;
  }

  const contest = upcoming.find((entry) => entry.contestId === picked);

  const title = cleanContestTitle(contest.title);

  if (!parseContestStart(contest.startTime)) {
    throw new Error(
      `Could not read the start time of "${title}" (${contest.startTime || 'empty'}), ` +
        'so Dajyu will not modify it.',
    );
  }

  if (hasStarted(contest.startTime)) {
    throw new Error(
      `"${title}" already started (${contest.startTime}). Dajyu never modifies a live or finished contest.` +
        (configured
          ? `\nDAJYU_CHECK_CONTEST is set to "${configured}". Clear it to pick from the upcoming contests instead.`
          : ''),
    );
  }

  showSection('Check', 'fairness audit');
  showKeyValue([
    ['Contest', chalk.bold(title)],
    ['ID', chalk.bold(contest.contestId)],
    ['Starts', contest.startTime],
  ]);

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
    spinner.warn(`Skipped unknown handle(s): ${invalidHandles.join(', ')}`);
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
  // Hash the configured ratings as the required multiset. The order across
  // slots does not matter, so Check reconciles by rating, not by position.
  const desiredRatings = [...config.ratings];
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

  const changes = plan.remove.length + plan.replace.length + plan.fill.length;
  const complete = plan.expected.length >= config.problemCount;

  showSection('Summary', `${participants.length} participant(s)`);
  showStats([
    { label: 'Participants', value: participants.length, tone: 'accent' },
    { label: 'Ban hash', value: bannedCount(banned), tone: 'warning' },
    {
      label: 'Problems',
      value: `${plan.expected.length} / ${config.problemCount}`,
      tone: complete ? 'success' : 'warning',
    },
  ]);

  showSection('Plan', changes === 0 ? 'nothing to change' : `${changes} change(s)`);
  showPlan(plan);

  if (changes === 0) {
    console.log();
    showSuccessPanel({
      heading: 'This mashup is already fair and complete',
      detail: [style.muted('Every slot is clean. Nothing was changed.')],
    });
    return { page, contestId: contest.contestId, title, changed: false };
  }

  console.log();
  let action;
  try {
    action = await askSelect({
      message: 'Apply these changes?',
      choices: [
        {
          name: `${style.success(symbols.check)}  Apply changes`,
          value: 'apply',
          description: 'Delete banned problems, then add replacements and fills',
        },
        backChoice('Back without applying', 'Leave the contest untouched'),
      ],
    });
  } catch (error) {
    if (!isBackError(error)) throw error;
    showNotice('Back', 'Nothing was changed.');
    return null;
  }

  if (action === BACK) {
    showNotice('Back', 'Nothing was changed.');
    return null;
  }

  // 6. Remove banned and surplus problems first so their letters become free again.
  const removals = [...plan.remove, ...plan.replace.map((entry) => entry.old)];
  if (removals.length > 0) {
    spinner.start(`Removing ${removals.length} problem(s)...`);
    const removed = await deleteContestProblems(
      page,
      config.groupCode,
      contest.contestId,
      removals,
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
  showSuccessPanel({
    heading: `"${title}" is fair and ready`,
    detail: kv([
      ['Contest', chalk.bold(contest.contestId)],
      ['Problems', `${verified.problems.length} ${style.muted('verified')}`],
      [
        'Changes',
        `${style.warning(String(plan.replace.length))} replaced   ${style.accent(
          String(plan.fill.length),
        )} added   ${style.danger(String(plan.remove.length))} removed`,
      ],
    ]),
    url,
  });

  return { page, contestId: contest.contestId, title, changed: true, url };
}
