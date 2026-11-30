import { problemKey } from './keys.js';

/** Fisher-Yates shuffle. `rng` is injectable so tests are deterministic. */
export function shuffle(list, rng = Math.random) {
  for (let index = list.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [list[index], list[swap]] = [list[swap], list[index]];
  }
  return list;
}

export function passesFilters(problem, filters = {}) {
  if (!problem?.rating) return false;

  if (filters.minContestId && problem.contestId && problem.contestId < filters.minContestId) {
    return false;
  }

  const tags = problem.tags ?? [];
  const include = filters.include ?? [];
  const exclude = filters.exclude ?? [];

  if (include.length > 0 && !tags.some((tag) => include.includes(tag))) return false;
  if (exclude.length > 0 && tags.some((tag) => exclude.includes(tag))) return false;

  return true;
}

/**
 * Group every fair problem by rating.
 *
 * A problem is skipped when any participant solved it (`banned`) or when an
 * earlier copy with the same name was already added (Div1/Div2 duplicates).
 */
export function buildPool(problems, banned, filters = {}, rng = Math.random) {
  const pool = new Map();
  const seen = new Set();

  for (const problem of problems) {
    if (!problem?.rating) continue;

    const key = problemKey(problem);
    if (!key || banned.has(key) || seen.has(key)) continue;
    if (!passesFilters(problem, filters)) continue;

    seen.add(key);
    if (!pool.has(problem.rating)) pool.set(problem.rating, []);
    pool.get(problem.rating).push(problem);
  }

  for (const list of pool.values()) shuffle(list, rng);
  return pool;
}

export function poolSizes(pool) {
  return new Map([...pool.entries()].map(([rating, list]) => [rating, list.length]));
}
