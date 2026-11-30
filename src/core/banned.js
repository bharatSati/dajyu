import { problemKey } from './keys.js';

/**
 * Build the ban hash: every problem solved by any participant.
 *
 * One `user.status` call per handle. The returned `Map` is keyed by
 * `problemKey()` and stores the problem's rating, so a banned problem can be
 * replaced by another problem of the same difficulty later.
 *
 * Unknown/renamed handles are reported and skipped; any other API failure
 * aborts the run so the fairness guarantee is never silently weakened.
 */
export async function buildBanned(handles, cf, { onProgress, onInvalidHandle } = {}) {
  const banned = new Map();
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

      const key = problemKey(submission.problem);
      if (!key) continue;

      const rating = submission.problem.rating ?? null;
      // A problem solved in several copies keeps the first known rating.
      if (!banned.has(key) || (banned.get(key) === null && rating !== null)) {
        banned.set(key, rating);
      }
    }
  }

  return banned;
}
