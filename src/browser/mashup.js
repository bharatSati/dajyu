import { problemCode } from '../core/keys.js';
import { BASE_URL, gotoCodeforces } from './session.js';

export class MashupEligibilityError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MashupEligibilityError';
  }
}

const ELIGIBILITY_MESSAGE =
  'This account cannot create mashups on Codeforces yet. The "Create Mashup Contest" ' +
  'button is only shown to accounts with enough rated participation (usually three rated ' +
  'contests). Log in with an eligible account, or create this mashup from an eligible account.';

function isMashupNewPage(page) {
  const path = new URL(page.url()).pathname.replace(/\/+$/, '');
  return path === '/mashup/new';
}

/**
 * Open the mashup creator the same way a user does:
 * Gym → Mashups → "Create Mashup Contest".
 *
 * Codeforces redirects ineligible accounts away from /mashup/new, so a missing
 * form is reported as an eligibility problem rather than a selector bug.
 */
export async function openMashupCreator(page) {
  // Match the manual path: Gym → Mashups → bottom-right "Create Mashup Contest".
  let navigation = await gotoCodeforces(page, `${BASE_URL}/gyms`);
  page = navigation.page;

  const mashupsLink = page
    .locator('#pageContent a[href*="/mashups"]')
    .filter({ hasText: /^mashups$/i })
    .first();

  if ((await mashupsLink.count()) > 0 && (await mashupsLink.isVisible().catch(() => false))) {
    const pending = page
      .waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 })
      .catch(() => null);
    await mashupsLink.click().catch(() => {});
    await pending;
  } else {
    navigation = await gotoCodeforces(page, `${BASE_URL}/mashups`);
    page = navigation.page;
  }

  const createLink = page
    .locator('#pageContent a[href*="/mashup/new"], #pageContent a')
    .filter({ hasText: /create\s+mashup\s+contest/i })
    .first();

  if ((await createLink.count()) > 0 && (await createLink.isVisible().catch(() => false))) {
    const pending = page
      .waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 })
      .catch(() => null);
    await createLink.click().catch(async () => {
      const direct = await gotoCodeforces(page, `${BASE_URL}/mashup/new`);
      page = direct.page;
    });
    await pending;
  } else {
    navigation = await gotoCodeforces(page, `${BASE_URL}/mashup/new`);
    page = navigation.page;
  }

  const hasForm = (await page.locator('#contestName').count()) > 0;
  if (!isMashupNewPage(page) || !hasForm) {
    throw new MashupEligibilityError(ELIGIBILITY_MESSAGE);
  }

  return page;
}

/** Read the CSRF token that the mashup form uses for its AJAX calls. */
async function readCsrfToken(page) {
  const token = await page
    .locator('#pageContent input[name="csrf_token"], form input[name="csrf_token"]')
    .first()
    .inputValue()
    .catch(() => null);

  if (!token) throw new Error('Could not read the Codeforces CSRF token from the mashup page.');
  return token;
}

/** POST to the same /data/mashup endpoint the mashup page itself uses. */
async function postMashupData(page, payload) {
  const result = await page.evaluate(async (data) => {
    const response = await fetch('/data/mashup', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: new URLSearchParams(data).toString(),
    });

    const text = await response.text();
    try {
      return { status: response.status, body: JSON.parse(text) };
    } catch {
      return { status: response.status, body: null, text: text.slice(0, 300) };
    }
  }, payload);

  if (result.body === null) {
    throw new Error(
      `Codeforces returned an unexpected response (HTTP ${result.status}): ${result.text || 'empty'}`,
    );
  }
  return result.body;
}

function contestIdFromSaveResult(result) {
  const value =
    result?.newMashupContestId ?? result?.contestId ?? result?.newContestId ?? result?.id ?? null;
  if (value === null || value === undefined) return null;
  const match = String(value).match(/\d+/);
  return match ? match[0] : null;
}

/**
 * Resolve each selected problem to the internal id the mashup editor expects.
 * Exported separately so the query phase can be tested without saving anything.
 */
export async function queryMashupProblems(page, problems) {
  if (!Array.isArray(problems) || problems.length === 0) {
    throw new Error('No problems were selected for the mashup.');
  }

  const token = await readCsrfToken(page);
  const problemsJson = [];

  for (let index = 0; index < problems.length; index += 1) {
    const code = problemCode(problems[index]);
    if (!code) throw new Error(`Problem at slot ${index + 1} has no contest id/index.`);

    const query = await postMashupData(page, {
      action: 'problemQuery',
      problemQuery: code,
      previouslyAddedProblemCount: String(index),
      csrf_token: token,
    });

    const found = query.problems?.[0];
    if (!found?.id) {
      throw new Error(`Codeforces could not find problem ${code} (${problems[index].name}).`);
    }

    problemsJson.push({ id: found.id, index: String.fromCharCode(65 + index) });
  }

  return { problemsJson, token };
}

/**
 * Create a mashup with the given title, duration and (optional) problems.
 *
 * An empty `problems` array is valid: Codeforces allows creating the mashup
 * first and adding problems later from the contest editor. Non-empty lists are
 * sent as `contestId + index` codes (e.g. 2039C1) to the exact endpoint the
 * page uses; `problemQuery` turns those into the internal ids that
 * `saveMashup` expects.
 */
export async function createMashup(page, { title, durationMinutes, problems = [] }) {
  if (!title || !String(title).trim()) throw new Error('Mashup title is empty.');
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1) {
    throw new Error('Mashup duration must be a positive number of minutes.');
  }
  if (!Array.isArray(problems)) throw new Error('problems must be an array.');

  let problemsJson = [];
  if (problems.length > 0) {
    ({ problemsJson } = await queryMashupProblems(page, problems));
  }

  const token = await readCsrfToken(page);
  const saved = await postMashupData(page, {
    action: 'saveMashup',
    isCloneContest: 'false',
    parentContestId: '',
    parentContestIdAndName: '',
    contestName: String(title).trim(),
    contestDuration: String(durationMinutes),
    problemsJson: JSON.stringify(problemsJson),
    csrf_token: token,
  });

  if (saved.success !== true && saved.success !== 'true') {
    const reason = saved.comment ?? saved.message ?? saved.error ?? 'unknown error';
    throw new Error(`Codeforces refused to create the mashup: ${reason}`);
  }

  const contestId = contestIdFromSaveResult(saved);
  if (!contestId) {
    throw new Error(
      'The mashup was created, but Codeforces did not return its contest id. ' +
        'Open Gym → Mashups to find it, then add it to the group manually.',
    );
  }

  return { contestId, page, problemsJson, response: saved };
}

/**
 * Read the problem list of a contest so the caller can verify the created
 * mashup really contains the selected problems.
 */
export async function readMashupProblems(page, contestId) {
  let lastError = null;

  for (const path of [`/contest/${contestId}/problems`, `/gym/${contestId}`]) {
    const navigation = await gotoCodeforces(page, `${BASE_URL}${path}`).catch((error) => {
      lastError = error;
      return null;
    });
    if (!navigation) continue;
    page = navigation.page;

    const rows = page.locator('#pageContent table tr');
    const count = await rows.count();
    if (count === 0) continue;

    const problems = await page
      .locator('#pageContent a[href*="/problem/"]')
      .evaluateAll((links) => {
        const byIndex = new Map();
        for (const link of links) {
          const href = link.getAttribute('href') ?? '';
          const match = href.match(/\/problem\/([^/?#]+)$/);
          const name = link.textContent.trim();
          if (!match || !name) continue;

          const index = match[1];
          const existing = byIndex.get(index);
          // The same href appears twice: once as the slot letter ("A") and once
          // as the problem title. Keep the longer text as the real name.
          if (!existing || name.length > existing.name.length) {
            byIndex.set(index, { index, name, href });
          }
        }
        return [...byIndex.values()];
      });

    if (problems.length > 0) return { page, problems };
  }

  if (lastError) throw lastError;
  throw new Error(`Could not read the problem list of contest ${contestId}.`);
}
