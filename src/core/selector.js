import { problemKey } from './keys.js';

export class PoolExhaustedError extends Error {
  constructor(rating) {
    super(`No unsolved problem is left at rating ${rating}.`);
    this.name = 'PoolExhaustedError';
    this.rating = rating;
  }
}

/** Pop a clean problem of the requested rating, skipping already-used names. */
export function takeFromPool(pool, rating, used) {
  const list = pool.get(rating) ?? [];

  while (list.length > 0) {
    const problem = list.pop();
    const key = problemKey(problem);
    if (!used.has(key)) {
      used.add(key);
      return problem;
    }
  }

  throw new PoolExhaustedError(rating);
}

/** Pick one problem per requested rating, in slot order. */
export function selectNew(ratings, pool) {
  const used = new Set();
  return ratings.map((rating) => takeFromPool(pool, rating, used));
}

/**
 * Keep every clean problem and replace banned ones with a problem of the same
 * rating. Returns one entry per slot: { old, new, changed }.
 */
export function repair(current, banned, pool) {
  const used = new Set(current.map((problem) => problemKey(problem)));

  return current.map((problem) => {
    if (!banned.has(problemKey(problem))) {
      return { old: problem, new: problem, changed: false };
    }

    const replacement = takeFromPool(pool, problem.rating, used);
    return { old: problem, new: replacement, changed: true };
  });
}
