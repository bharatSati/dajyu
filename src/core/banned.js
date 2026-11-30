import { problemKey, problemSourceCode } from './keys.js';

function aliasKey(name, rating) {
  return `${name}\u0000${rating}`;
}

/**
 * An empty ban hash.
 *
 * Problems are identified by their exact Codeforces code (e.g. `2039C1`), not
 * only by their title: distinct problems can share a title, sometimes with
 * different ratings. The `aliases` map additionally treats `normalised name +
 * rating` as the same problem, so Div1/Div2 and mashup copies are banned
 * together while a same-titled problem of another rating stays available.
 * A solved problem with no rating falls back to banning its whole title, because
 * its exact place in the rated pool cannot be identified.
 */
export function createBanned() {
  return {
    codes: new Map(), // exact code -> { code, name, rating }
    aliases: new Map(), // normalised name + rating -> true
    unknownNames: new Map(), // normalised name -> number of unrated copies
    count: 0,
  };
}

function trackUnknown(banned, name, delta) {
  if (!name) return;
  const next = (banned.unknownNames.get(name) ?? 0) + delta;
  if (next > 0) banned.unknownNames.set(name, next);
  else banned.unknownNames.delete(name);
}

/** Add one solved problem to the ban hash. */
export function addBanned(banned, problem) {
  const code = problemSourceCode(problem);
  const name = problemKey(problem);
  if (!code && !name) return;

  const identity = code || `~${name}`;
  const rating = problem?.rating ?? null;
  const existing = banned.codes.get(identity);

  if (!existing) {
    banned.codes.set(identity, { code: code || null, name, rating });
    banned.count += 1;
    if (rating === null) trackUnknown(banned, name, 1);
    else if (name) banned.aliases.set(aliasKey(name, rating), true);
  } else if (existing.rating === null && rating !== null) {
    existing.rating = rating;
    trackUnknown(banned, name, -1);
    if (name) banned.aliases.set(aliasKey(name, rating), true);
  }
}

/** True when this problem (or one of its Div1/Div2 copies) was solved. */
export function isBanned(banned, problem) {
  if (!banned || !problem) return false;

  const code = problemSourceCode(problem);
  if (code && banned.codes.has(code)) return true;

  const name = problemKey(problem);
  if (!name) return false;

  const rating = problem?.rating ?? null;
  if (rating !== null && banned.aliases.has(aliasKey(name, rating))) return true;

  // A solved copy whose rating (and therefore its exact place in the pool) is
  // unknown cannot be told apart from same-titled problems, so ban the title.
  if (banned.unknownNames.has(name)) return true;

  // Without a rating on the checked problem, the alias cannot be used safely.
  // Callers normally resolve ratings first; fall back to any copy with the name.
  if (rating === null) {
    for (const entry of banned.codes.values()) {
      if (entry.name === name) return true;
    }
  }

  return false;
}

/**
 * The rating stored for a banned problem, or null when it is unknown or
 * several copies with the same title have different ratings.
 */
export function bannedRating(banned, problem) {
  if (!banned || !problem) return null;

  const code = problemSourceCode(problem);
  const exact = code ? banned.codes.get(code) : null;
  if (exact && exact.rating !== null) return exact.rating;

  const name = problemKey(problem);
  if (!name) return null;

  const ratings = new Set();
  for (const entry of banned.codes.values()) {
    if (entry.name === name && entry.rating !== null) ratings.add(entry.rating);
  }

  return ratings.size === 1 ? [...ratings][0] : null;
}

export function bannedCount(banned) {
  return banned?.count ?? 0;
}

/**
 * Build the ban hash: every problem solved by any participant.
 *
 * One `user.status` call per handle. Each accepted submission is stored by its
 * exact source code, with a name+rating alias so copies are banned together.
 *
 * Unknown/renamed handles are reported and skipped; any other API failure
 * aborts the run so the fairness guarantee is never silently weakened.
 */
export async function buildBanned(handles, cf, { onProgress, onInvalidHandle } = {}) {
  const banned = createBanned();
  let index = 0;

  for (const handle of handles) {
    index += 1;
    onProgress?.({ handle, index, total: handles.length });

    let submissions;
    try {
      submissions = await cf.userStatus(handle);
    } catch (error) {
      if (onInvalidHandle && /not found|no such user|user with handle/i.test(error.message)) {
        onInvalidHandle(handle, error);
        continue;
      }
      throw error;
    }

    for (const submission of submissions) {
      if (submission.verdict !== 'OK' || !submission.problem) continue;
      addBanned(banned, submission.problem);
    }
  }

  return banned;
}
