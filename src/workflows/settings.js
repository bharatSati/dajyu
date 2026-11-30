import chalk from 'chalk';

import { ensureGroupAccess, listAccountGroups } from '../browser/session.js';
import { updateEnvFile } from '../config/envFile.js';
import {
  identityChanged,
  loadConfig,
  MAX_RATING,
  MIN_RATING,
  normalizeGroupCode,
  normalizeHandle,
  RATING_STEP,
  validateConfig,
} from '../config/settings.js';
import {
  askInput,
  askSelect,
  BACK,
  backChoice,
  isBackError,
} from '../tui/prompts.js';
import { createSpinner, success, showSection, warn } from '../tui/render.js';
import { style, symbols } from '../tui/theme.js';

const MAX_SLOTS = 26;
const MANUAL_GROUP = Symbol('dajyu.manualGroup');
const RATING_CHOICES = Array.from(
  { length: (MAX_RATING - MIN_RATING) / RATING_STEP + 1 },
  (_, index) => MIN_RATING + index * RATING_STEP,
);

const BOOLEAN_CHOICES = [
  { name: 'Enabled', value: 'true' },
  { name: 'Disabled', value: 'false' },
];

const PARTICIPANT_CHOICES = [
  {
    name: 'Contest registrants',
    value: 'registrants',
    description: "Use the contest's own registrant list",
  },
  {
    name: 'Group members',
    value: 'groupMembers',
    description: "Use everyone who has joined the group's leaderboard",
  },
];

function splitList(value) {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseRatings(value) {
  return splitList(value).map((item) => (/^\d+$/.test(item) ? Number(item) : Number.NaN));
}

function positiveInteger(value, label) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text) || Number(text) < 1) return `${label} must be a positive integer`;
  return true;
}

function timeError(value) {
  return /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(value ?? '').trim())
    ? true
    : 'Use 24-hour time, for example 23:00';
}

const SETTINGS_GROUPS = [
  {
    id: 'account',
    label: 'Account & group',
    description: 'Codeforces handle and the group Dajyu manages',
    summary: (config) => `${config.handle || 'no handle'}  ·  ${config.groupCode || 'no group'}`,
    fields: [
      {
        key: 'DAJYU_HANDLE',
        label: 'Handle',
        type: 'text',
        description: 'Codeforces account that must be signed in',
        display: (config) => config.handle || '(empty)',
        default: (config) => config.handle || '',
        validate: (value) => (value.trim() ? true : 'Handle is required'),
        env: (value) => ({ DAJYU_HANDLE: normalizeHandle(value) }),
        restart: true,
      },
      {
        key: 'DAJYU_GROUP',
        label: 'Group',
        type: 'group',
        description: 'Default group; pick one from your Codeforces groups',
        display: (config) => config.groupCode || '(empty)',
        default: (config) => config.groupCode || '',
        validate: (value) => (value.trim() ? true : 'Group is required'),
        env: (value) => ({ DAJYU_GROUP: normalizeGroupCode(value) }),
        restart: true,
      },
    ],
  },
  {
    id: 'check',
    label: 'Check fairness',
    description: 'How Check reads participants and fills a contest',
    summary: (config) =>
      `${config.participantSource}  ·  ${config.check.fillMissing ? 'fill missing' : 'no fill'}`,
    fields: [
      {
        key: 'DAJYU_PARTICIPANT_SOURCE',
        label: 'Participants',
        type: 'select',
        description: 'Who counts as a participant during Check',
        choices: PARTICIPANT_CHOICES,
        display: (config) => config.participantSource,
        default: (config) => config.participantSource,
        env: (value) => ({ DAJYU_PARTICIPANT_SOURCE: value }),
      },
      {
        key: 'DAJYU_CHECK_CONTEST',
        label: 'Preferred contest',
        type: 'text',
        description: 'Contest id or title; empty means the upcoming-contest picker',
        hint: 'Empty uses the picker. A value only pre-selects an upcoming contest.',
        display: (config) => config.check.contest || '(upcoming picker)',
        default: (config) => config.check.contest || '',
        validate: () => true,
        env: (value) => ({ DAJYU_CHECK_CONTEST: String(value ?? '').trim() }),
      },
      {
        key: 'DAJYU_CHECK_FILL_MISSING',
        label: 'Fill missing slots',
        type: 'boolean',
        description: 'Add problems until the mashup reaches the rating count',
        display: (config) => (config.check.fillMissing ? 'enabled' : 'disabled'),
        default: (config) => (config.check.fillMissing ? 'true' : 'false'),
        env: (value) => ({ DAJYU_CHECK_FILL_MISSING: value }),
      },
    ],
  },
  {
    id: 'problems',
    label: 'Problem selection',
    description: 'Ratings, difficulty order, tags and handle filters',
    summary: (config) =>
      `${config.ratings.length} slots  ·  ${config.shuffleRatings ? 'shuffled' : 'ordered'}  ·  ` +
      `${config.tags.exclude.length} excluded tag(s)`,
    fields: [
      {
        key: 'DAJYU_RATINGS',
        label: 'Problem slots',
        type: 'slots',
        description: 'Add, delete or change the rating of each problem slot',
        display: (config) => `${config.ratings.length} slots`,
        env: (value) => {
          const ratings = parseRatings(value);
          return {
            DAJYU_RATINGS: ratings.join(','),
            DAJYU_PROBLEM_COUNT: String(ratings.length),
          };
        },
      },
      {
        key: 'DAJYU_SHUFFLE_RATINGS',
        label: 'Shuffle slots',
        type: 'boolean',
        description: 'Randomise the difficulty curve on every Check run',
        display: (config) => (config.shuffleRatings ? 'enabled' : 'disabled'),
        default: (config) => (config.shuffleRatings ? 'true' : 'false'),
        env: (value) => ({ DAJYU_SHUFFLE_RATINGS: value }),
      },
      {
        key: 'DAJYU_INCLUDE_TAGS',
        label: 'Include tags',
        type: 'text',
        description: 'If set, a problem must have at least one of these tags',
        hint: 'Comma separated. Empty allows every tag.',
        display: (config) => config.tags.include.join(', ') || '(any tag)',
        default: (config) => config.tags.include.join(','),
        validate: () => true,
        env: (value) => ({ DAJYU_INCLUDE_TAGS: splitList(value).join(',') }),
      },
      {
        key: 'DAJYU_EXCLUDE_TAGS',
        label: 'Exclude tags',
        type: 'text',
        description: 'A problem with any of these tags is never picked',
        hint: 'Comma separated. Example: *special,interactive',
        display: (config) => config.tags.exclude.join(', ') || '(none)',
        default: (config) => config.tags.exclude.join(','),
        validate: () => true,
        env: (value) => ({ DAJYU_EXCLUDE_TAGS: splitList(value).join(',') }),
      },
      {
        key: 'DAJYU_MIN_CONTEST_ID',
        label: 'Minimum contest id',
        type: 'text',
        description: 'Skip problems from contests older than this id',
        display: (config) => String(config.minContestId),
        default: (config) => String(config.minContestId),
        validate: (value) =>
          String(value ?? '').trim() === '' || positiveInteger(value, 'Minimum contest id'),
        env: (value) => ({ DAJYU_MIN_CONTEST_ID: String(value ?? '').trim() }),
      },
      {
        key: 'DAJYU_EXTRA_HANDLES',
        label: 'Extra handles',
        type: 'text',
        description: 'Additional handles included by Check, such as guests',
        hint: 'Comma separated. Empty = none.',
        display: (config) => config.extraHandles.join(', ') || '(none)',
        default: (config) => config.extraHandles.join(','),
        validate: () => true,
        env: (value) => ({
          DAJYU_EXTRA_HANDLES: splitList(value).map(normalizeHandle).join(','),
        }),
      },
      {
        key: 'DAJYU_IGNORE_HANDLES',
        label: 'Ignored handles',
        type: 'text',
        description: 'Handles whose solves are not counted during Check',
        hint: 'Comma separated. Empty = none.',
        display: (config) => config.ignoreHandles.join(', ') || '(none)',
        default: (config) => config.ignoreHandles.join(','),
        validate: () => true,
        env: (value) => ({
          DAJYU_IGNORE_HANDLES: splitList(value).map(normalizeHandle).join(','),
        }),
      },
    ],
  },
  {
    id: 'mashup',
    label: 'Mashup defaults',
    description: 'Title, duration and local start time for new mashups',
    summary: (config) => `${config.mashup.durationMinutes} min  ·  starts ${config.mashup.startTime}`,
    fields: [
      {
        key: 'DAJYU_TITLE_TEMPLATE',
        label: 'Title template',
        type: 'text',
        description: 'Placeholders: {n}, {date}, {group}, {handle}',
        display: (config) => config.mashup.titleTemplate,
        default: (config) => config.mashup.titleTemplate,
        validate: (value) => (value.trim() ? true : 'Title template is required'),
        env: (value) => ({ DAJYU_TITLE_TEMPLATE: String(value).trim() }),
      },
      {
        key: 'DAJYU_DURATION_MINUTES',
        label: 'Duration',
        type: 'text',
        description: 'Contest length in minutes',
        display: (config) => `${config.mashup.durationMinutes} minutes`,
        default: (config) => String(config.mashup.durationMinutes),
        validate: (value) => positiveInteger(value, 'Duration'),
        env: (value) => ({ DAJYU_DURATION_MINUTES: String(value).trim() }),
      },
      {
        key: 'DAJYU_START_TIME',
        label: 'Start time',
        type: 'text',
        description: 'Local 24-hour time; moves to tomorrow if it has already passed',
        hint: '24-hour time, for example 23:00',
        display: (config) => config.mashup.startTime,
        default: (config) => config.mashup.startTime,
        validate: timeError,
        env: (value) => ({ DAJYU_START_TIME: String(value).trim() }),
      },
    ],
  },
  {
    id: 'ai',
    label: 'AI analysis',
    description: 'Groq primary with a Gemini fallback',
    summary: (config) =>
      config.ai.enabled ? `enabled  ·  ${config.ai.model}` : 'disabled',
    fields: [
      {
        key: 'DAJYU_AI_ENABLED',
        label: 'AI analysis',
        type: 'boolean',
        description: 'Enable the optional AI analysis menu',
        display: (config) => (config.ai.enabled ? 'enabled' : 'disabled'),
        default: (config) => (config.ai.enabled ? 'true' : 'false'),
        env: (value) => ({ DAJYU_AI_ENABLED: value }),
      },
      {
        key: 'DAJYU_AI_MODEL',
        label: 'Groq model',
        type: 'text',
        description: 'Primary model, served by Groq',
        display: (config) => config.ai.model,
        default: (config) => config.ai.model,
        validate: (value) => (value.trim() ? true : 'Groq model is required'),
        env: (value) => ({ DAJYU_AI_MODEL: String(value).trim() }),
      },
      {
        key: 'DAJYU_AI_FALLBACK_MODEL',
        label: 'Gemini model',
        type: 'text',
        description: 'Fallback model, served by Gemini',
        display: (config) => config.ai.fallbackModel,
        default: (config) => config.ai.fallbackModel,
        validate: (value) => (value.trim() ? true : 'Gemini model is required'),
        env: (value) => ({ DAJYU_AI_FALLBACK_MODEL: String(value).trim() }),
      },
    ],
  },
];

async function promptText(field, config) {
  const hint = [field.hint, 'Esc  back'].filter(Boolean).join('   ·   ');
  if (hint) console.log(`  ${style.muted(hint)}`);

  return askInput({
    message: `${field.label}:`,
    default: field.default(config),
    validate: (value) => field.validate(value),
  });
}

async function promptField(field, config) {
  if (field.type === 'boolean') {
    return askSelect({
      message: `${field.label}:`,
      choices: [...BOOLEAN_CHOICES, backChoice('Back to settings')],
      default: field.default(config),
    });
  }

  if (field.type === 'select') {
    return askSelect({
      message: `${field.label}:`,
      choices: [...field.choices, backChoice('Back to settings')],
      default: field.default(config),
    });
  }

  return promptText(field, config);
}

async function applyField(field, value, config, { quiet = false } = {}) {
  const verified = { handle: config.handle, groupCode: config.groupCode };
  const updates = field.env(value);
  await updateEnvFile(updates);

  // dotenv already ran at startup, so keep process.env in sync and rebuild the
  // in-memory config from the same precedence rules as a fresh launch.
  for (const [key, next] of Object.entries(updates)) {
    process.env[key] = next;
  }
  const { config: refreshed } = await loadConfig();
  Object.assign(config, refreshed);

  if (!quiet) success(`${field.label} saved to .env`);

  const errors = validateConfig(config);
  if (errors.length > 0) {
    warn(`This change makes the configuration invalid: ${errors[0]}`);
  }

  const restartRequired = Boolean(field.restart) && identityChanged(config, verified);
  if (restartRequired) {
    warn('Restart Dajyu to verify the new account or group. Create and Check stay locked until then.');
  }

  return restartRequired;
}

/** Pick the default group from the account's own Codeforces group list. */
async function pickAccountGroup(config, state) {
  const spinner = createSpinner('Reading your Codeforces groups...');
  spinner.start();

  let listing;
  try {
    listing = await listAccountGroups(state.page, config.handle);
    state.page = listing.page;
    spinner.succeed(`Found ${listing.groups.length} group(s) for ${listing.handle}`);
  } catch (error) {
    spinner.fail('Could not read your groups');
    warn(`${error.message}\nType a group name or code instead.`);
    return MANUAL_GROUP;
  }

  if (listing.groups.length === 0) {
    warn(`No groups found for ${listing.handle}. Type a group name or code instead.`);
    return MANUAL_GROUP;
  }

  const current = String(config.groupCode ?? '').toLowerCase();

  for (;;) {
    let picked;
    try {
      picked = await askSelect({
        message: 'Which group should Dajyu use?',
        choices: [
          ...listing.groups.map((group) => ({
            name: `${chalk.bold(group.name)}  ${style.muted(`(${group.code})`)}${
              group.code.toLowerCase() === current ? style.accent('  current') : ''
            }`,
            value: group.code,
            description:
              group.code.toLowerCase() === current
                ? 'Currently configured group'
                : `Group code ${group.code}`,
          })),
          {
            name: `${style.muted('⌨')}  Type a group name or code`,
            value: MANUAL_GROUP,
            description: 'Use a group that is not in the list',
          },
          backChoice('Back to account settings'),
        ],
        default: listing.groups.find((group) => group.code.toLowerCase() === current)?.code,
        pageSize: 12,
      });
    } catch (error) {
      if (isBackError(error)) return BACK;
      throw error;
    }

    if (picked === BACK || picked === MANUAL_GROUP) return picked;

    const accessSpinner = createSpinner(`Checking manager access to ${picked}...`);
    accessSpinner.start();
    try {
      const access = await ensureGroupAccess(state.page, picked, { handle: config.handle });
      state.page = access.page;
      accessSpinner.succeed(`Manager access to ${access.name || access.code}`);
      return access.code;
    } catch (error) {
      accessSpinner.fail('Cannot use that group');
      warn(error.message);
    }
  }
}

/** Interactive slot editor for the default problem ratings. */
async function editProblemSlots(field, config) {
  let slots = [...config.ratings];
  const initial = slots.join(',');
  let saved = false;

  const persist = async () => {
    await applyField(field, slots.join(','), config, { quiet: true });
    saved = slots.join(',') !== initial;
  };

  const promptRating = async (message, current) => {
    try {
      return await askSelect({
        message,
        choices: [
          ...RATING_CHOICES.map((rating) => ({
            name: String(rating),
            value: rating,
            description: rating === current ? 'Current rating' : `Rating ${rating}`,
          })),
          backChoice('Back to slots'),
        ],
        default: current,
        pageSize: 12,
      });
    } catch (error) {
      if (isBackError(error)) return BACK;
      throw error;
    }
  };

  for (;;) {
    showSection('Problem slots', `${slots.length} slots`);
    const slotWidth = String(slots.length).length;

    const choices = slots.map((rating, index) => ({
      name: `${chalk.bold(`Slot ${String(index + 1).padStart(slotWidth)}`)}  ${style.accent(
        String(rating),
      )}`,
      value: `slot:${index}`,
      description: 'Change the rating or delete this slot',
    }));
    choices.push({
      name: `${style.brand('+')}  Add slot`,
      value: 'add',
      description: `Add a slot with rating ${MIN_RATING}`,
    });
    choices.push({
      name: `${style.muted('◇')}  Set slot count`,
      value: 'count',
      description: 'Grow or shrink the list to an exact problem count',
    });
    choices.push(backChoice('Back to problem selection'));

    let selected;
    try {
      selected = await askSelect({
        message: 'Edit a problem slot:',
        choices,
        pageSize: 12,
      });
    } catch (error) {
      if (isBackError(error)) {
        if (saved) success(`Problem slots saved to .env (${slots.length} problems)`);
        return;
      }
      throw error;
    }

    if (selected === BACK) {
      if (saved) success(`Problem slots saved to .env (${slots.length} problems)`);
      return;
    }

    if (selected === 'add') {
      if (slots.length >= MAX_SLOTS) {
        warn(`Codeforces contests support at most ${MAX_SLOTS} problem slots.`);
        continue;
      }
      const rating = await promptRating('Rating for the new slot:', MIN_RATING);
      if (rating === BACK) continue;
      slots.push(rating);
      await persist();
      continue;
    }

    if (selected === 'count') {
      let countText;
      try {
        countText = await askInput({
          message: 'How many problem slots?',
          default: String(slots.length),
        });
      } catch (error) {
        if (isBackError(error)) continue;
        throw error;
      }

      const count = Number(String(countText).trim());
      if (!Number.isInteger(count) || count < 1 || count > MAX_SLOTS) {
        warn(`Use a whole number between 1 and ${MAX_SLOTS}.`);
        continue;
      }

      if (count < slots.length) warn(`Removed ${slots.length - count} slot(s).`);
      if (count > slots.length) {
        while (slots.length < count) slots.push(MIN_RATING);
      } else {
        slots = slots.slice(0, count);
      }
      await persist();
      continue;
    }

    const index = Number(selected.slice('slot:'.length));
    const rating = slots[index];

    let action;
    try {
      action = await askSelect({
        message: `Slot ${index + 1} (${rating}):`,
        choices: [
          {
            name: `${style.brand('✎')}  Change rating`,
            value: 'edit',
            description: `Current rating ${rating}`,
          },
          {
            name: `${style.danger(symbols.cross)}  Delete slot`,
            value: 'delete',
            description: 'Remove this slot and reduce the problem count',
          },
          backChoice('Back to slots'),
        ],
      });
    } catch (error) {
      if (isBackError(error)) continue;
      throw error;
    }

    if (action === BACK) continue;

    if (action === 'delete') {
      if (slots.length <= 1) {
        warn('At least one problem slot is required.');
        continue;
      }
      slots.splice(index, 1);
      await persist();
      continue;
    }

    const next = await promptRating(`Rating for slot ${index + 1}:`, rating);
    if (next === BACK) continue;
    slots[index] = next;
    await persist();
  }
}

async function editGroup(group, config, state) {
  const labelWidth = Math.max(...group.fields.map((field) => field.label.length));
  let restartRequired = false;

  for (;;) {
    showSection(group.label, '.env defaults');

    const choices = group.fields.map((field) => ({
      name: `${chalk.bold(field.label.padEnd(labelWidth))}  ${style.muted(field.display(config))}`,
      value: field.key,
      description: field.description,
    }));
    choices.push(backChoice('Back'));

    let selected;
    try {
      selected = await askSelect({
        message: 'Edit which setting?',
        choices,
        pageSize: 12,
      });
    } catch (error) {
      if (isBackError(error)) return restartRequired;
      throw error;
    }
    if (selected === BACK) return restartRequired;

    const field = group.fields.find((candidate) => candidate.key === selected);
    let value;
    try {
      if (field.type === 'slots') {
        await editProblemSlots(field, config);
        continue;
      }

      if (field.type === 'group') {
        const picked = await pickAccountGroup(config, state);
        if (picked === BACK) continue;
        value = picked === MANUAL_GROUP ? await promptText(field, config) : picked;
      } else {
        value = await promptField(field, config);
      }
    } catch (error) {
      if (isBackError(error)) continue;
      throw error;
    }
    if (value === BACK) continue;

    if (await applyField(field, value, config)) restartRequired = true;
  }
}

/** Interactive editor for the defaults in the project `.env` file. */
export async function runSettings({ config, verifiedIdentity = null, page = null }) {
  const state = { page };
  let changed = false;

  const needsRestart = () =>
    verifiedIdentity ? identityChanged(config, verifiedIdentity) : changed;

  for (;;) {
    showSection('Settings', '.env defaults');
    const choices = SETTINGS_GROUPS.map((group) => ({
      name: `${chalk.bold(group.label.padEnd(18))}  ${style.muted(group.summary(config))}`,
      value: group.id,
      description: group.description,
    }));
    choices.push(backChoice('Back to main menu'));

    let selected;
    try {
      selected = await askSelect({
        message: 'Which settings?',
        choices,
        pageSize: 12,
      });
    } catch (error) {
      if (isBackError(error)) return { restartRequired: needsRestart(), page: state.page };
      throw error;
    }
    if (selected === BACK) return { restartRequired: needsRestart(), page: state.page };

    const group = SETTINGS_GROUPS.find((candidate) => candidate.id === selected);
    if (await editGroup(group, config, state)) changed = true;
  }
}
