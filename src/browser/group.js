import { formatStartDay, formatStartTime, startsMatch } from '../core/schedule.js';
import { BASE_URL, gotoCodeforces } from './session.js';

/** Path of a group page, with the code URL-encoded. */
function groupUrl(groupCode, suffix = '') {
  return `${BASE_URL}/group/${encodeURIComponent(groupCode)}${suffix}`;
}

/** True when the page really is inside the requested group. */
function isOnGroup(page, groupCode) {
  const segments = new URL(page.url()).pathname.split('/').filter(Boolean);
  if (segments[0] !== 'group') return false;
  try {
    return decodeURIComponent(segments[1] ?? '').toLowerCase() === groupCode.toLowerCase();
  } catch {
    return (segments[1] ?? '').toLowerCase() === groupCode.toLowerCase();
  }
}

/**
 * Read every contest listed for a group.
 *
 * Returns rows shaped like:
 *   { contestId, title, startTime, length, preparedBy, isPublic, editHref }
 */
export async function listGroupContests(page, groupCode) {
  const navigation = await gotoCodeforces(page, groupUrl(groupCode, '/contests'));
  page = navigation.page;

  if (!isOnGroup(page, groupCode)) {
    throw new Error(`Could not open group "${groupCode}" contests page.`);
  }

  const rows = page.locator('#pageContent tr[data-contestid]');
  const count = await rows.count();
  const contests = [];

  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);
    const contestId = await row.getAttribute('data-contestid');
    const cells = await row.locator('td').evaluateAll((elements) =>
      elements.map((cell) => cell.innerText.replace(/\s+/g, ' ').trim()),
    );

    // The first cell is "<title><br><a>Enter »</a>…"; keep only the title line
    // so callers never see the navigation links.
    const title = await row
      .locator('td')
      .first()
      .evaluate((cell) =>
        (cell.innerText || '')
          .split('\n')
          .map((line) => line.replace(/\s+/g, ' ').trim())
          .find(Boolean) ?? '',
      );

    const editHref = await row
      .locator('a[href*="/contests/manage/edit/"]')
      .first()
      .getAttribute('href')
      .catch(() => null);
    const contestHref = await row
      .locator('a[href*="/contest/"]')
      .first()
      .getAttribute('href')
      .catch(() => null);

    contests.push({
      contestId,
      contestHref,
      editHref,
      title: title || cells[0] || '',
      startTime: cells[1] ?? '',
      length: cells[2] ?? '',
      preparedBy: cells[4] ?? '',
      isPublic: !(await row.getAttribute('class'))?.includes('highlighted-row'),
    });
  }

  return { page, contests };
}

/**
 * Read every member handle shown on the group's members page.
 * Codeforces shows the handle as the first profile link in each row.
 */
export async function getGroupMembers(page, groupCode) {
  const navigation = await gotoCodeforces(page, groupUrl(groupCode, '/members'));
  page = navigation.page;

  if (!isOnGroup(page, groupCode)) {
    throw new Error(`Could not open group "${groupCode}" members page.`);
  }

  const handles = await page
    .locator('#pageContent table tr td:first-child a[href^="/profile/"]')
    .evaluateAll((links) =>
      links
        .map((link) => link.textContent.trim())
        .filter(Boolean),
    );

  const unique = [...new Map(handles.map((handle) => [handle.toLowerCase(), handle])).values()];
  return { page, handles: unique };
}

/**
 * Add an existing contest (usually the mashup just created) to a group.
 *
 * Codeforces normally asks for confirmation when the contest is not public.
 * Posting the hidden form with the contest id performs the same action without
 * needing to click through the in-page dialog.
 */
export async function addContestToGroup(page, groupCode, contestId) {
  const id = String(contestId).trim();
  if (!/^\d+$/.test(id)) throw new Error(`Invalid contest id: ${contestId}`);

  const navigation = await gotoCodeforces(page, groupUrl(groupCode, '/contests/add'));
  page = navigation.page;
  await page.locator('#addContestFormHidden').waitFor({ state: 'attached', timeout: 15000 });

  // The hidden form carries a fresh CSRF token; submit it with our contest id.
  const pending = page
    .waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 })
    .catch(() => null);

  await page
    .evaluate((value) => {
      const hidden = document.querySelector('#addContestFormHidden');
      const contestInput = document.querySelector('#contestIdHidden');
      if (!hidden || !contestInput) throw new Error('Add-contest form is missing.');
      contestInput.value = value;
      hidden.submit();
    }, id)
    .catch((error) => {
      // The navigation itself can destroy the JS context mid-call.
      if (!/context was destroyed|navigation/i.test(error.message)) throw error;
    });

  await pending;
  await page.waitForLoadState('domcontentloaded').catch(() => {});

  const { contests } = await listGroupContests(page, groupCode);
  const added = contests.find((contest) => contest.contestId === id);
  if (!added) {
    throw new Error(
      `The contest was created but Codeforces did not list it in group "${groupCode}". ` +
        `Open the group and add contest ${id} manually.`,
    );
  }

  return { page, contests, contest: added };
}

function contestEditUrl(groupCode, contestId) {
  return groupUrl(groupCode, `/contests/manage/edit/${encodeURIComponent(contestId)}`);
}

/**
 * Set a group contest's start time from the group's edit page.
 *
 * Codeforces stores the start in server time and shows it in the browser's
 * local time (`clientTimezoneOffset`). The date/time inputs are filled directly
 * because the page's datepick/timeEntry widgets rewrite `HH:MM` to `HH:MM:SS`
 * when their change handlers fire.
 */
export async function scheduleGroupContest(page, groupCode, contestId, startAt) {
  const id = String(contestId).trim();
  if (!/^\d+$/.test(id)) throw new Error(`Invalid contest id: ${contestId}`);

  const day = formatStartDay(startAt);
  const time = formatStartTime(startAt);

  let navigation = await gotoCodeforces(page, contestEditUrl(groupCode, id));
  page = navigation.page;
  if (!isOnGroup(page, groupCode)) {
    throw new Error(`Could not open the edit page for contest ${id} in group "${groupCode}".`);
  }

  const form = page.locator('form:has(input[name="startDay"])').first();
  await form.waitFor({ state: 'attached', timeout: 15000 });

  await page.evaluate(
    ({ day: nextDay, time: nextTime }) => {
      const startDay = document.querySelector('form input[name="startDay"]');
      const startTime = document.querySelector('form input[name="startTime"]');
      if (!startDay || !startTime) throw new Error('Start-time fields are missing.');
      startDay.value = nextDay;
      startTime.value = nextTime;
    },
    { day, time },
  );

  const pending = page
    .waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 })
    .catch(() => null);
  await form.locator('#generic').click();
  await pending;
  await page.waitForLoadState('domcontentloaded').catch(() => {});

  // Re-open the edit page and confirm Codeforces kept the requested start.
  navigation = await gotoCodeforces(page, contestEditUrl(groupCode, id));
  page = navigation.page;
  await page.locator('form:has(input[name="startDay"])').first().waitFor({ state: 'attached', timeout: 15000 });

  const saved = await page.evaluate(() => ({
    startDay: document.querySelector('form input[name="startDay"]')?.value ?? '',
    startTime: document.querySelector('form input[name="startTime"]')?.value ?? '',
    initialDatetime: document.querySelector('input[name="initialDatetime"]')?.value ?? '',
  }));

  if (!startsMatch(saved.startDay, saved.startTime, day, time)) {
    // The edit form can normalise or hide its fields. Fall back to the group
    // listing, which is the same source Check reads, before reporting failure.
    let listed = null;
    try {
      const listing = await listGroupContests(page, groupCode);
      page = listing.page;
      const entry = listing.contests.find((contest) => contest.contestId === id);
      const match = String(entry?.startTime ?? '').match(
        /^([A-Z][a-z]{2}\/\d{1,2}\/\d{4})\s+(\d{1,2}:\d{2})/,
      );
      if (match) listed = { startDay: match[1], startTime: match[2] };
    } catch {
      // Keep the edit-page values and report the mismatch below.
    }

    if (!listed || !startsMatch(listed.startDay, listed.startTime, day, time)) {
      throw new Error(
        `Codeforces did not save the start time (wanted ${day} ${time}, got ${saved.startDay} ${saved.startTime}).`,
      );
    }

    return {
      page,
      contestId: id,
      startDay: listed.startDay,
      startTime: listed.startTime,
      initialDatetime: saved.initialDatetime,
    };
  }

  return { page, contestId: id, startDay: saved.startDay, startTime: saved.startTime, initialDatetime: saved.initialDatetime };
}
