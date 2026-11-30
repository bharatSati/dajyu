import { problemKey } from './keys.js';
import { shuffle } from './pool.js';
import { takeFromPool } from './selector.js';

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
 * - Every current problem that any participant has solved is replaced with an
 *   unsolved problem of the **same rating**.
 * - When the contest has fewer problems than `problemCount`, missing slots are
 *   filled from `desiredRatings` (each rating used at most once).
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
  const used = new Set(current.map(problemKey));
  const keep = [];
  const replace = [];

  for (const problem of current) {
    const key = problemKey(problem);
    if (!banned.has(key)) {
      keep.push(problem);
      continue;
    }

    const rating = problem.rating ?? banned.get(key) ?? null;
    if (!rating) {
      throw new Error(
        `Could not tell the rating of "${problem.name}", so it cannot be replaced fairly. ` +
          'Remove it manually or pick a contest whose problems come from the Codeforces problemset.',
      );
    }

    const replacement = takeFromPool(pool, rating, used);
    replace.push({ old: problem, new: replacement });
  }

  const presentRatings = new Set([...keep, ...replace.map((entry) => entry.new)].map((problem) => problem.rating));
  const needed = Math.max(0, problemCount - keep.length - replace.length);
  const fill = [];

  if (fillMissing && needed > 0) {
    const candidates = shuffle(
      desiredRatings.filter((rating) => !presentRatings.has(rating)),
      rng,
    );

    for (let index = 0; index < needed; index += 1) {
      let rating = candidates[index];

      if (rating === undefined) {
        // Rare case: the contest already contains ratings outside the default
        // list. Fall back to any remaining rating that the pool still has.
        const extra = shuffle(
          [...pool.keys()].filter((candidate) => !presentRatings.has(candidate)),
          rng,
        );
        rating = extra[0];
      }

      if (rating === undefined) {
        throw new Error(
          `Cannot fill the mashup to ${problemCount} problems: no unused rating is left in the pool.`,
        );
      }

      const problem = takeFromPool(pool, rating, used);
      fill.push(problem);
      presentRatings.add(rating);
    }
  }

  return {
    keep,
    replace,
    fill,
    expected: [...keep, ...replace.map((entry) => entry.new), ...fill],
    missingCount: needed,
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
