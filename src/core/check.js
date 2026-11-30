import { bannedRating, isBanned } from './banned.js';
import { problemCode, problemKey, problemSourceCode } from './keys.js';
import { shuffle } from './pool.js';
import { takeFromPool } from './selector.js';

/** Index the problemset by exact code and by normalised title. */
export function buildProblemLookups(problems) {
  const byCode = new Map();
  const byName = new Map();

  for (const problem of problems) {
    const code = problemCode(problem);
    if (code) byCode.set(code, problem);

    const name = problemKey(problem);
    if (!name) continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(problem);
  }

  return { byCode, byName };
}

/**
 * Match a current problem to its original problemset entry.
 *
 * Exact source code wins. A title is usable only when it is unique; a shared
 * title returns `{ original: null, reason: 'ambiguous' }` so the caller can read
 * the editor's `problemQuery` instead of guessing another copy's rating.
 */
export function matchProblemSource(problem, lookups) {
  const code = problemSourceCode(problem);
  const exact = code ? lookups.byCode.get(code) : null;
  if (exact) return { original: exact, reason: 'code' };

  const candidates = lookups.byName.get(problemKey(problem)) ?? [];
  if (candidates.length === 1) return { original: candidates[0], reason: 'name' };
  if (candidates.length > 1) return { original: null, reason: 'ambiguous' };
  return { original: null, reason: 'missing' };
}

/**
 * The group contest listing puts navigation links ("Enter »",
 * "Virtual participation »") in the same cell as the title. Keep only the
 * real title.
 */
export function cleanContestTitle(title) {
  return String(title ?? '')
    .replace(/(?:\s+(?:Enter|Virtual participation)\s*»?)+\s*$/gi, '')
    .trim();
}

/**
 * Work out what Check has to change.
 *
 * The ratings in `desiredRatings` (the Settings problem slots) are the required
 * multiset. A contest problem is eligible only while its rating still has an
 * unfilled slot in that multiset; everything else is removed, no matter where it
 * sits in the contest. This means the final contest always has exactly the
 * requested ratings, in any order.
 *
 * Within a rating, clean problems are preferred over solved ones: a solved
 * problem is removed instead of being replaced whenever a clean problem of the
 * same rating can take the slot. Only when a required rating has more slots than
 * clean candidates is a solved problem replaced with an unsolved one of the same
 * rating.
 *
 * Nothing is mutated: the caller shows this plan and applies it after the user
 * confirms. `used` covers current problems plus replacements, so no problem can
 * appear twice.
 */
export function planCheck({
  current,
  banned,
  pool,
  desiredRatings = [],
  problemCount = desiredRatings.length,
  fillMissing = true,
  rng = Math.random,
}) {
  // Hash the ratings the settings require. Duplicates count as separate slots.
  const required = new Map();
  for (const rating of desiredRatings) {
    required.set(rating, (required.get(rating) ?? 0) + 1);
  }

  // Count the clean and solved candidates for every required rating, so we can
  // decide which ones are worth keeping before touching the pool.
  const cleanCount = new Map();
  const solvedCount = new Map();

  for (const problem of current) {
    if (!problem.rating || !required.has(problem.rating)) continue;
    const bucket = isBanned(banned, problem) ? solvedCount : cleanCount;
    bucket.set(problem.rating, (bucket.get(problem.rating) ?? 0) + 1);
  }

  // Per rating: keep as many clean problems as possible, then replace solved
  // ones only for the slots that clean problems cannot fill.
  const keepClean = new Map();
  const keepSolved = new Map();
  const missing = [];

  for (const [rating, slots] of required) {
    const clean = Math.min(slots, cleanCount.get(rating) ?? 0);
    const solved = Math.min(slots - clean, solvedCount.get(rating) ?? 0);
    keepClean.set(rating, clean);
    keepSolved.set(rating, solved);

    for (let index = clean + solved; index < slots; index += 1) {
      missing.push(rating);
    }
  }

  const used = new Set(current.map(problemKey));
  const keep = [];
  const replace = [];
  const remove = [];

  for (const problem of current) {
    const rating = problem.rating ?? bannedRating(banned, problem) ?? null;
    const solved = isBanned(banned, problem);

    if (rating === null || !required.has(rating)) {
      remove.push(problem);
      continue;
    }

    if (!solved && (keepClean.get(rating) ?? 0) > 0) {
      keepClean.set(rating, keepClean.get(rating) - 1);
      keep.push(problem);
      continue;
    }

    if (solved && (keepSolved.get(rating) ?? 0) > 0) {
      keepSolved.set(rating, keepSolved.get(rating) - 1);
      const replacement = takeFromPool(pool, rating, used);
      replace.push({ old: problem, new: replacement });
      continue;
    }

    // Surplus of a required rating, a solved problem we can drop, or a rating the
    // settings do not ask for.
    remove.push(problem);
  }

  const fill = [];
  if (fillMissing) {
    for (const rating of shuffle(missing, rng)) {
      fill.push(takeFromPool(pool, rating, used));
    }
  }

  return {
    keep,
    replace,
    remove,
    fill,
    expected: [...keep, ...replace.map((entry) => entry.new), ...fill],
    missingCount: missing.length,
  };
}

/**
 * Codeforces' own next-free-index rule: letters (A, B, … Z, AA, AB, …) for
 * normal contests, numbers when every existing index is numeric.
 */
export function nextFreeIndex(used, chars = 'letters') {
  const taken = new Set(used.map(String));

  if (chars === 'numbers') {
    for (let index = 1; index <= 99; index += 1) {
      if (!taken.has(String(index))) return String(index);
    }
    throw new Error('No free numeric problem index is left (maximum 99 problems).');
  }

  let prefix = '';
  for (;;) {
    for (let index = 0; index < 26; index += 1) {
      const candidate = prefix + String.fromCharCode(65 + index);
      if (!taken.has(candidate)) return candidate;
    }
    prefix += 'Z';
  }
}

/** Assign `count` free indices, mirroring the mashup editor. */
export function assignIndices(used, count) {
  const taken = used.map(String);
  const numeric = taken.length > 0 && taken.every((index) => String(parseInt(index, 10)) === index);
  const result = [];

  for (let index = 0; index < count; index += 1) {
    const next = nextFreeIndex(taken, numeric ? 'numbers' : 'letters');
    taken.push(next);
    result.push(next);
  }

  return result;
}

const MONTHS = new Map(
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(
    (name, index) => [name, index],
  ),
);

/** Parse the group listing's "Nov/30/2026 23:00UTC+5.5" into a local Date. */
export function parseContestStart(value) {
  const match = String(value ?? '').match(/^([A-Z][a-z]{2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/);
  if (!match || !MONTHS.has(match[1])) return null;

  return new Date(
    Number(match[3]),
    MONTHS.get(match[1]),
    Number(match[2]),
    Number(match[4]),
    Number(match[5]),
    0,
    0,
  );
}

export function hasStarted(startTime, now = new Date()) {
  const start = parseContestStart(startTime);
  return start ? start <= now : false;
}
