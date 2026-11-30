const API_ROOT = 'https://codeforces.com/api';

/** Codeforces allows roughly one request every two seconds. */
export const MIN_INTERVAL_MS = 2000;
const MAX_RETRIES = 5;

export class CodeforcesApiError extends Error {
  constructor(message, { status, method } = {}) {
    super(message);
    this.name = 'CodeforcesApiError';
    this.status = status;
    this.method = method;
  }
}

let lastRequestAt = 0;
let chain = Promise.resolve();

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Serialise every API call so the global rate limit is never exceeded. */
function enqueue(task) {
  const run = chain.then(task, task);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function call(method, params = {}) {
  return enqueue(async () => {
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      const wait = MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
      if (wait > 0) await sleep(wait);
      lastRequestAt = Date.now();

      const url = new URL(`${API_ROOT}/${method}`);
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, String(value));
      }

      let response;
      let body;
      try {
        response = await fetch(url, {
          headers: {
            'User-Agent': 'Dajyu/0.1 (Codeforces mashup manager)',
            Accept: 'application/json',
          },
        });
        body = await response.json();
      } catch (error) {
        if (attempt === MAX_RETRIES) {
          throw new CodeforcesApiError(`Network error while calling ${method}: ${error.message}`, {
            method,
          });
        }
        await sleep(1000 * 2 ** attempt);
        continue;
      }

      if (body.status === 'OK') return body.result;

      const comment = body.comment ?? `HTTP ${response.status}`;
      const retryable =
        response.status === 503 ||
        /call limit exceeded|try again later|temporar|internal/i.test(comment);

      if (retryable && attempt < MAX_RETRIES) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }

      throw new CodeforcesApiError(comment, { status: response.status, method });
    }

    throw new CodeforcesApiError(`Gave up calling ${method} after ${MAX_RETRIES} retries.`, {
      method,
    });
  });
}

/** All problems and their global statistics. */
export async function problemsetProblems() {
  return call('problemset.problems');
}

/** Every submission of one user, newest first. */
export async function userStatus(handle) {
  return call('user.status', { handle });
}

/** Validate handles (batched) and read their current info. */
export async function userInfo(handles) {
  const list = Array.isArray(handles) ? handles : [handles];
  const unique = [...new Set(list.map((handle) => String(handle).trim()).filter(Boolean))];
  if (unique.length === 0) return [];

  const result = [];
  for (let index = 0; index < unique.length; index += 500) {
    const batch = unique.slice(index, index + 500);
    result.push(...(await call('user.info', { handles: batch.join(';') })));
  }
  return result;
}

export const cf = { problemsetProblems, userStatus, userInfo };
