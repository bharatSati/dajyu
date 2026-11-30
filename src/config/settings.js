import fs from 'node:fs/promises';
import path from 'node:path';

import { CONFIG_PATH, DAJYU_DIR } from './paths.js';

/** Defaults used when a field is missing from config.json. */
export const DEFAULT_CONFIG = {
  handle: '',
  groupCode: '',
  participantSource: 'registrants',
  problemCount: 10,
  ratings: [800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700],
  shuffleRatings: true,
  tags: {
    include: [],
    exclude: ['*special', 'interactive'],
  },
  minContestId: 1000,
  extraHandles: [],
  ignoreHandles: [],
  check: {
    contest: '',
    fillMissing: true,
  },
  mashup: {
    titleTemplate: 'Practice Mashup #{n}',
    durationMinutes: 120,
    startTime: '23:00',
  },
  ai: {
    enabled: false,
    provider: 'groq',
    fallbackProvider: 'gemini',
    model: 'openai/gpt-oss-120b',
    fallbackModel: 'gemini-3.8-flash',
    apiKeyEnv: 'GROQ_API_KEY',
    fallbackApiKeyEnv: 'GEMINI_API_KEY',
  },
};

export const MIN_RATING = 800;
export const MAX_RATING = 3500;
export const RATING_STEP = 100;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseList(value) {
  if (value === undefined || value === null) return undefined;
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseInteger(value) {
  if (value === undefined || value === null || String(value).trim() === '') return undefined;
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseBoolean(value) {
  if (value === undefined || value === null || String(value).trim() === '') return undefined;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
}

/**
 * Apply `.env` overrides on top of config.json.
 *
 * Codeforces handles, groups and mashup defaults all live in `.env` so they can
 * be edited without touching the JSON file. Environment values always win.
 * Empty values are ignored, so leaving a line blank keeps the config default.
 */
export function applyEnvDefaults(config, env = process.env) {
  const next = config;

  const handle = env.DAJYU_HANDLE?.trim();
  if (handle) next.handle = normalizeHandle(handle);

  const group = env.DAJYU_GROUP?.trim();
  if (group) next.groupCode = normalizeGroupCode(group);

  const participantSource = env.DAJYU_PARTICIPANT_SOURCE?.trim();
  if (participantSource) next.participantSource = participantSource;

  const ratings = parseList(env.DAJYU_RATINGS);
  if (ratings !== undefined && ratings.length > 0) {
    next.ratings = ratings.map((rating) => parseInteger(rating)).filter(Number.isFinite);
    // Problem count follows the rating list unless it is set explicitly.
    if (env.DAJYU_PROBLEM_COUNT === undefined || String(env.DAJYU_PROBLEM_COUNT).trim() === '') {
      next.problemCount = next.ratings.length;
    }
  }

  const problemCount = parseInteger(env.DAJYU_PROBLEM_COUNT);
  if (problemCount !== undefined && !Number.isNaN(problemCount)) {
    next.problemCount = problemCount;
  }

  // Randomise the slot order (difficulty curve) unless explicitly disabled.
  const shuffleRatings = parseBoolean(env.DAJYU_SHUFFLE_RATINGS);
  if (shuffleRatings !== undefined) next.shuffleRatings = shuffleRatings;

  if (env.DAJYU_INCLUDE_TAGS !== undefined) {
    next.tags = { ...next.tags, include: parseList(env.DAJYU_INCLUDE_TAGS) };
  }
  if (env.DAJYU_EXCLUDE_TAGS !== undefined) {
    next.tags = { ...next.tags, exclude: parseList(env.DAJYU_EXCLUDE_TAGS) };
  }

  const minContestId = parseInteger(env.DAJYU_MIN_CONTEST_ID);
  if (minContestId !== undefined && !Number.isNaN(minContestId)) next.minContestId = minContestId;

  if (env.DAJYU_EXTRA_HANDLES !== undefined) {
    next.extraHandles = parseList(env.DAJYU_EXTRA_HANDLES).map(normalizeHandle);
  }
  if (env.DAJYU_IGNORE_HANDLES !== undefined) {
    next.ignoreHandles = parseList(env.DAJYU_IGNORE_HANDLES).map(normalizeHandle);
  }

  const checkContest = env.DAJYU_CHECK_CONTEST?.trim();
  if (checkContest) {
    next.check = { ...next.check, contest: checkContest };
  }

  const checkFillMissing = parseBoolean(env.DAJYU_CHECK_FILL_MISSING);
  if (checkFillMissing !== undefined) {
    next.check = { ...next.check, fillMissing: checkFillMissing };
  }

  const titleTemplate = env.DAJYU_TITLE_TEMPLATE?.trim();
  if (titleTemplate) next.mashup = { ...next.mashup, titleTemplate };

  const durationMinutes = parseInteger(env.DAJYU_DURATION_MINUTES);
  if (durationMinutes !== undefined && !Number.isNaN(durationMinutes)) {
    next.mashup = { ...next.mashup, durationMinutes };
  }

  const startTime = env.DAJYU_START_TIME?.trim();
  if (startTime) next.mashup = { ...next.mashup, startTime };

  const aiEnabled = parseBoolean(env.DAJYU_AI_ENABLED);
  if (aiEnabled !== undefined) next.ai = { ...next.ai, enabled: aiEnabled };

  const provider = env.DAJYU_AI_PROVIDER?.trim();
  if (provider) next.ai = { ...next.ai, provider };

  const fallbackProvider = env.DAJYU_AI_FALLBACK_PROVIDER?.trim();
  if (fallbackProvider) next.ai = { ...next.ai, fallbackProvider };

  const model = env.DAJYU_AI_MODEL?.trim();
  if (model) next.ai = { ...next.ai, model };

  const fallbackModel = env.DAJYU_AI_FALLBACK_MODEL?.trim();
  if (fallbackModel) next.ai = { ...next.ai, fallbackModel };

  return next;
}

/** Accept a bare handle, "@handle", or a profile URL. */
export function normalizeHandle(value) {
  const trimmed = String(value ?? '').trim().replace(/^@/, '');
  const match = trimmed.match(/\/profile\/([^/?#]+)/i);
  return match ? match[1] : trimmed;
}

/** Accept a bare group code or a codeforces.com/group/<code> URL. */
export function normalizeGroupCode(value) {
  const trimmed = String(value ?? '').trim();
  const match = trimmed.match(/\/group\/([^/?#]+)/i);
  return (match ? match[1] : trimmed).replace(/\/+$/, '');
}

/**
 * Whether the account or group differs from the identity a browser session was
 * verified with. Handles are compared case-insensitively; group codes are not.
 */
export function identityChanged(config, verified) {
  if (!config || !verified) return false;

  const handle = (value) => String(value ?? '').trim().toLowerCase();
  const group = (value) => String(value ?? '').trim();

  return (
    handle(config.handle) !== handle(verified.handle) ||
    group(config.groupCode) !== group(verified.groupCode)
  );
}

function mergeDefaults(defaults, value) {
  if (!isPlainObject(defaults) || !isPlainObject(value)) {
    return value === undefined ? defaults : value;
  }

  const merged = { ...defaults };
  for (const [key, child] of Object.entries(value)) {
    merged[key] = mergeDefaults(defaults[key], child);
  }
  return merged;
}

/**
 * Validate the parts of the config that must always be consistent.
 * Returns an array of human-readable problems (empty when valid).
 */
export function validateConfig(config) {
  const errors = [];

  if (!Array.isArray(config.ratings) || config.ratings.length === 0) {
    errors.push('ratings must be a non-empty array');
  } else {
    if (config.ratings.length !== config.problemCount) {
      errors.push('problemCount must equal ratings.length');
    }
    for (const rating of config.ratings) {
      if (
        !Number.isInteger(rating) ||
        rating < MIN_RATING ||
        rating > MAX_RATING ||
        rating % RATING_STEP !== 0
      ) {
        errors.push(
          `invalid rating ${rating}: must be a multiple of ${RATING_STEP} between ${MIN_RATING} and ${MAX_RATING}`,
        );
      }
    }
  }

  if (!Number.isInteger(config.problemCount) || config.problemCount < 1) {
    errors.push('problemCount must be a positive integer');
  }

  if (typeof config.shuffleRatings !== 'boolean') {
    errors.push('shuffleRatings must be true or false');
  }

  if (!['groupMembers', 'registrants'].includes(config.participantSource)) {
    errors.push('participantSource must be "groupMembers" or "registrants"');
  }

  if (typeof config.check?.contest !== 'string') {
    errors.push('check.contest must be a string (empty means the latest contest)');
  }

  if (typeof config.check?.fillMissing !== 'boolean') {
    errors.push('check.fillMissing must be true or false');
  }

  if (config.handle !== undefined && typeof config.handle !== 'string') {
    errors.push('handle must be a string');
  }

  if (config.groupCode !== undefined && typeof config.groupCode !== 'string') {
    errors.push('groupCode must be a string');
  }

  if (!Number.isInteger(config.mashup?.durationMinutes) || config.mashup.durationMinutes < 1) {
    errors.push('mashup.durationMinutes must be a positive integer');
  }

  if (typeof config.mashup?.titleTemplate !== 'string' || !config.mashup.titleTemplate.trim()) {
    errors.push('mashup.titleTemplate is required');
  }

  if (typeof config.mashup?.startTime !== 'string' || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(config.mashup.startTime)) {
    errors.push('mashup.startTime must be HH:MM in 24-hour time (e.g. 23:00)');
  }

  if (!Array.isArray(config.tags?.include) || !Array.isArray(config.tags?.exclude)) {
    errors.push('tags.include and tags.exclude must be arrays');
  }

  if (config.ai?.enabled) {
    if (config.ai.provider !== 'groq') {
      errors.push('ai.provider must be "groq"');
    }
    if (config.ai.fallbackProvider !== 'gemini') {
      errors.push('ai.fallbackProvider must be "gemini"');
    }
    if (!config.ai.model) errors.push('ai.model is required when AI is enabled');
    if (!config.ai.fallbackModel) {
      errors.push('ai.fallbackModel is required when AI is enabled');
    }
  }

  return errors;
}

/**
 * Load config.json, filling in defaults for missing fields.
 * Returns the merged config plus whether the file already existed.
 */
export async function loadConfig() {
  let raw;
  try {
    raw = await fs.readFile(CONFIG_PATH, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { config: applyEnvDefaults(structuredClone(DEFAULT_CONFIG)), exists: false };
    }
    throw error;
  }

  const parsed = JSON.parse(raw);
  return { config: applyEnvDefaults(mergeDefaults(DEFAULT_CONFIG, parsed)), exists: true };
}

/** Write config.json atomically, creating ~/.dajyu if needed. */
export async function saveConfig(config) {
  await fs.mkdir(DAJYU_DIR, { recursive: true });
  const tmpPath = path.join(DAJYU_DIR, `.config.json.${process.pid}.tmp`);
  await fs.writeFile(tmpPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, CONFIG_PATH);
  return config;
}
