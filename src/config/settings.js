import fs from 'node:fs/promises';
import path from 'node:path';

import { CONFIG_PATH, DAJYU_DIR } from './paths.js';

/** Defaults used when a field is missing from config.json. */
export const DEFAULT_CONFIG = {
  handle: '',
  groupCode: '',
  participantSource: 'groupMembers',
  problemCount: 5,
  ratings: [1200, 1400, 1600, 1800, 2000],
  tags: {
    include: [],
    exclude: ['*special', 'interactive'],
  },
  minContestId: 1000,
  extraHandles: [],
  ignoreHandles: [],
  mashup: {
    titleTemplate: 'Practice Mashup #{n}',
    durationMinutes: 120,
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

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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
      if (!Number.isInteger(rating) || rating < 800 || rating > 3500 || rating % 100 !== 0) {
        errors.push(`invalid rating ${rating}: must be a multiple of 100 between 800 and 3500`);
      }
    }
  }

  if (!Number.isInteger(config.problemCount) || config.problemCount < 1) {
    errors.push('problemCount must be a positive integer');
  }

  if (!['groupMembers', 'registrants'].includes(config.participantSource)) {
    errors.push('participantSource must be "groupMembers" or "registrants"');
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
      return { config: structuredClone(DEFAULT_CONFIG), exists: false };
    }
    throw error;
  }

  const parsed = JSON.parse(raw);
  return { config: mergeDefaults(DEFAULT_CONFIG, parsed), exists: true };
}

/** Write config.json atomically, creating ~/.dajyu if needed. */
export async function saveConfig(config) {
  await fs.mkdir(DAJYU_DIR, { recursive: true });
  const tmpPath = path.join(DAJYU_DIR, `.config.json.${process.pid}.tmp`);
  await fs.writeFile(tmpPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, CONFIG_PATH);
  return config;
}
