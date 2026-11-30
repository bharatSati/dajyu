import { problemKey } from './keys.js';

/**
 * Build the set of problems already solved by any participant.
 *
 * One `user.status` call per handle. Unknown/renamed handles are reported and
 * skipped; any other API failure aborts the run so the fairness guarantee is
 * never silently weakened.
 */
export async function buildBanned(handles, cf, { onProgress, onInvalidHandle } = {}) {
  const banned = new Set();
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
      if (submission.verdict === 'OK' && submission.problem) {
        banned.add(problemKey(submission.problem));
      }
    }
  }

  return banned;
}
