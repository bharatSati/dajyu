import fs from 'node:fs/promises';
import readline from 'node:readline/promises';

import chalk from 'chalk';
import { chromium } from 'playwright';

import { BROWSER_PROFILE_DIR } from '../config/paths.js';

export const BASE_URL = 'https://codeforces.com';

export class SessionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SessionError';
  }
}

/**
 * Launch a persistent browser context so the Codeforces login survives
 * between runs. Credentials are never stored by Dajyu.
 *
 * Codeforces sits behind a bot check that rejects Playwright's bundled
 * Chromium and headless mode. A real, headed Chrome with the automation flags
 * removed passes it; bundled Chromium is kept as a fallback for machines
 * without Chrome installed.
 */
export async function openSession({ headless = false } = {}) {
  await fs.mkdir(BROWSER_PROFILE_DIR, { recursive: true });

  const options = {
    headless,
    viewport: { width: 1366, height: 900 },
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--disable-blink-features=AutomationControlled', '--no-first-run', '--no-default-browser-check'],
    // Playwright disables Chrome's sandbox by default, which triggers the
    // "unsupported command-line flag: --no-sandbox" warning.
    chromiumSandbox: true,
  };

  const sandboxError = (error) => /sandbox|namespace|SUID|setuid/i.test(error.message);

  let context;
  let browserLabel = 'Google Chrome';
  let browserWarning = null;
  try {
    context = await chromium.launchPersistentContext(BROWSER_PROFILE_DIR, {
      ...options,
      channel: 'chrome',
    });
  } catch (error) {
    if (sandboxError(error)) {
      context = await chromium.launchPersistentContext(BROWSER_PROFILE_DIR, {
        ...options,
        channel: 'chrome',
        chromiumSandbox: false,
      });
    } else if (/chrome|channel|executable|not found|distribution/i.test(error.message)) {
      browserLabel = 'bundled Chromium';
      browserWarning =
        `Google Chrome could not start, so bundled Chromium is being used. ` +
        `(${error.message.split('\n')[0]})`;
      try {
        context = await chromium.launchPersistentContext(BROWSER_PROFILE_DIR, options);
      } catch (fallbackError) {
        if (!sandboxError(fallbackError)) throw fallbackError;
        context = await chromium.launchPersistentContext(BROWSER_PROFILE_DIR, {
          ...options,
          chromiumSandbox: false,
        });
      }
    } else {
      throw error;
    }
  }

  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  let page = context.pages()[0] ?? (await context.newPage());
  page = (await gotoCodeforces(page, BASE_URL)).page;

  const executable = await detectExecutable(context);
  return {
    context,
    page,
    browserLabel: executable ? `${browserLabel} — ${executable}` : browserLabel,
    browserWarning,
  };
}

const CHALLENGE_TITLES = /just a moment|attention required|security verification/i;
const CLOSED_MESSAGE = 'Target page, context or browser has been closed';

/** Wait for a Cloudflare-style "checking your browser" page to clear. */
export async function waitForCodeforces(page, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (page.isClosed()) throw new Error(CLOSED_MESSAGE);
    const title = await page.title().catch(() => '');
    const body = await page.locator('body').innerText().catch(() => '');
    const challenged =
      CHALLENGE_TITLES.test(title) || /performing security verification/i.test(body);

    if (!challenged) return;
    await page.waitForTimeout(1000);
  }

  throw new SessionError(
    'Codeforces is still showing its security verification page. ' +
      'Complete the check in the browser window, then try again.',
  );
}

/** Navigate to Codeforces and wait out any bot-check interstitial. */
async function navigate(page, url, timeout) {
  if (page.isClosed()) throw new Error(CLOSED_MESSAGE);

  let response;
  try {
    response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
  } catch (error) {
    // Codeforces aborts the navigation when it redirects an unknown group back
    // to the referring page. Keep the page so the caller can inspect its URL.
    if (!/net::ERR_ABORTED/i.test(error.message)) throw error;
    await page.waitForLoadState('domcontentloaded').catch(() => {});
    await page.waitForTimeout(500).catch(() => {});
  }

  if (page.isClosed()) throw new Error(CLOSED_MESSAGE);
  await waitForCodeforces(page);
  return response ?? null;
}

/**
 * Navigate to Codeforces. If the current tab was closed (for example by a
 * challenge/login flow), open a fresh tab and retry once.
 * Returns the response and the page that was actually used.
 */
export async function gotoCodeforces(page, url, { timeout = 45000 } = {}) {
  try {
    return { response: await navigate(page, url, timeout), page };
  } catch (error) {
    if (!/target page, context or browser has been closed/i.test(error.message)) throw error;

    const context = page.context();
    if (!context.browser()?.isConnected()) {
      throw new SessionError(
        'The browser window was closed. Run Dajyu again — your Codeforces login is saved.',
      );
    }

    const fresh = await context.newPage();
    try {
      return { response: await navigate(fresh, url, timeout), page: fresh };
    } catch {
      throw new SessionError(
        'The browser window was closed. Run Dajyu again — your Codeforces login is saved.',
      );
    }
  }
}

/** Return a usable page, creating a new tab if only the old tab was closed. */
async function ensureLivePage(page) {
  if (!page.isClosed()) return page;

  const context = page.context();
  if (!context.browser()?.isConnected()) {
    throw new SessionError(
      'The browser window was closed. Run Dajyu again — your Codeforces login is saved.',
    );
  }

  return context.newPage();
}

/** Read the executable actually used by the launched browser. */
async function detectExecutable(context) {
  const page = await context.newPage();
  try {
    await page.goto('chrome://version', { waitUntil: 'domcontentloaded', timeout: 10000 });
    const text = await page.locator('body').innerText();
    return text.match(/Executable Path\s+(.+)/)?.[1]?.trim() ?? null;
  } catch {
    return null;
  } finally {
    await page.close().catch(() => {});
  }
}

/** Read the logged-in handle from the header, or null when logged out. */
export async function getLoggedInHandle(page) {
  const links = page.locator('.lang-chooser a[href^="/profile/"], #header a[href^="/profile/"]');
  if ((await links.count()) === 0) return null;

  const href = await links.first().getAttribute('href');
  const handle = href?.split('/').filter(Boolean).pop();
  return handle ? decodeURIComponent(handle) : null;
}

async function waitForEnter() {
  if (!process.stdin.isTTY) {
    throw new SessionError('Login is required, but the terminal is not interactive.');
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    await rl.question(chalk.dim('  Press Enter to continue... '));
  } finally {
    rl.close();
  }
}

/**
 * Block until the browser is logged in with the configured handle.
 * Returns the handle that is actually logged in.
 */
export async function ensureCorrectAccount(page, expectedHandle) {
  for (;;) {
    page = await ensureLivePage(page);
    const current = await getLoggedInHandle(page);

    if (current && current.toLowerCase() === expectedHandle.toLowerCase()) {
      return current;
    }

    if (!current) {
      console.log(chalk.yellow('\n  You are not logged in to Codeforces.'));
      console.log(
        chalk.dim('  Log in in the opened browser window (keep it open), then press Enter here.'),
      );
    } else {
      console.log(
        chalk.yellow(`\n  Logged in as ${chalk.bold(current)}, expected ${chalk.bold(expectedHandle)}.`),
      );
      console.log(
        chalk.dim('  Switch to the correct account in the browser (keep it open), then press Enter here.'),
      );
    }

    await waitForEnter();
    page = await ensureLivePage(page);
    page = (await gotoCodeforces(page, BASE_URL)).page;
  }
}

async function hasVisibleManagerControl(page, groupCode) {
  const selectors = [
    `#pageContent a[href*="/group/${groupCode}/contest/new"]`,
    `#pageContent a[href*="/group/${groupCode}/edit"]`,
    `#pageContent a[href*="addContest"]`,
  ];

  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if ((await locator.count()) > 0 && (await locator.isVisible())) return true;
  }

  const control = page
    .locator('#pageContent a, #pageContent button')
    .filter({ hasText: /add contest|create contest|new contest/i })
    .first();
  return (await control.count()) > 0 && (await control.isVisible());
}

async function canOpenManagerPage(page, url) {
  const navigation = await gotoCodeforces(page, url);
  page = navigation.page;
  const response = navigation.response;
  if (!response || response.status() >= 400) return { ok: false, page };

  // Codeforces sends an unknown group back to the referring page, which may be
  // another group. Require the URL to be the manager page we asked for.
  const expectedPath = new URL(url).pathname;
  const path = new URL(page.url()).pathname;
  if (path !== expectedPath && !path.startsWith(`${expectedPath}/`)) return { ok: false, page };

  const content = page.locator('#pageContent');
  if ((await content.count()) === 0) return { ok: false, page };

  const text = await content.innerText();
  if (/access denied|not allowed|not enough rights|insufficient rights/i.test(text)) {
    return { ok: false, page };
  }

  const ok = (await content.locator('form input, form button, form textarea').count()) > 0;
  return { ok, page };
}

/**
 * Compare group names loosely, so "Chole Bhature", "chole_bhature" and
 * "Chole-Bhature" all fold to the same value.
 */
export function foldGroupName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function groupCodeFromHref(href) {
  return href?.match(/^\/group\/([^/?#]+)/)?.[1] ?? null;
}

/** Read the group name/code pairs shown on a /groups page. */
async function readGroupList(page) {
  const links = page.locator('#pageContent a.groupName');
  const count = await links.count();
  const groups = [];

  for (let index = 0; index < count; index += 1) {
    const link = links.nth(index);
    const code = groupCodeFromHref(await link.getAttribute('href'));
    if (!code) continue;
    groups.push({ code: decodeURIComponent(code), name: (await link.innerText()).trim() });
  }

  return groups;
}

/**
 * Read every group listed for a handle on Codeforces' `/groups/with/<handle>`
 * page. This includes private groups the account belongs to.
 */
export async function listAccountGroups(page, handle) {
  const owner = String(handle ?? '').trim() || (await getLoggedInHandle(page));
  if (!owner) throw new SessionError('Could not read the logged-in Codeforces handle.');

  const navigation = await gotoCodeforces(
    page,
    `${BASE_URL}/groups/with/${encodeURIComponent(owner)}`,
  );
  page = navigation.page;

  const groups = await readGroupList(page);
  const unique = [...new Map(groups.map((group) => [group.code.toLowerCase(), group])).values()];
  unique.sort((a, b) => a.name.localeCompare(b.name));

  return { page, handle: owner, groups: unique };
}

/** Match a configured value against a group list by code first, then by name. */
export function findGroupMatch(groups, input) {
  const code = String(input ?? '').trim().toLowerCase();
  const byCode = groups.find((group) => group.code.toLowerCase() === code);
  if (byCode) return byCode;

  const folded = foldGroupName(input);
  if (!folded) return null;
  return groups.find((group) => foldGroupName(group.name) === folded) ?? null;
}

async function readLastPageNumber(page) {
  const labels = await page.locator('.pagination span.page-index').allInnerTexts();
  const numbers = labels.map((label) => Number.parseInt(label, 10)).filter(Number.isFinite);
  return numbers.length > 0 ? Math.max(...numbers) : 1;
}

/**
 * Turn a group name (or a guessed code) into a real Codeforces group code.
 *
 * A group's name is not its code: URLs look like /group/AbCd1234/contests.
 * The logged-in user's own groups are listed at /groups/with/<handle>, which
 * includes private groups. The public directory is scanned as a fallback.
 */
export async function resolveGroupCode(page, input, { maxPages = 40, onProgress, handle } = {}) {
  const code = input.trim();
  const owner = handle ?? (await getLoggedInHandle(page).catch(() => null));

  if (owner) {
    const navigation = await gotoCodeforces(
      page,
      `${BASE_URL}/groups/with/${encodeURIComponent(owner)}`,
    );
    page = navigation.page;
    const match = findGroupMatch(await readGroupList(page), code);
    if (match) return { ...match, page };
  }

  let navigation = await gotoCodeforces(page, `${BASE_URL}/groups`);
  page = navigation.page;

  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
    onProgress?.(pageNumber);

    if (pageNumber > 1) {
      navigation = await gotoCodeforces(page, `${BASE_URL}/groups/page/${pageNumber}`);
      page = navigation.page;
    }

    const match = findGroupMatch(await readGroupList(page), code);
    if (match) return { ...match, page };

    if (pageNumber >= (await readLastPageNumber(page))) break;
  }

  return { code: null, name: null, page };
}

/**
 * Check whether the logged-in account can manage a group.
 * Returns a reason instead of throwing so the caller can try resolving a name.
 */
async function probeGroupAccess(page, code) {
  const contestsUrl = `${BASE_URL}/group/${encodeURIComponent(code)}/contests`;

  page = await ensureLivePage(page);
  const navigation = await gotoCodeforces(page, contestsUrl);
  page = navigation.page;
  const response = navigation.response;

  // An unknown group code redirects back to the referring page, which can be a
  // different group. Make sure the URL really is the requested group.
  const segments = new URL(page.url()).pathname.split('/').filter(Boolean);
  let finalCode = null;
  try {
    finalCode = segments[1] ? decodeURIComponent(segments[1]) : null;
  } catch {
    finalCode = segments[1] ?? null;
  }
  const onRequestedGroup =
    segments[0] === 'group' && finalCode?.toLowerCase() === code.toLowerCase();

  if (!response || response.status() === 404 || !onRequestedGroup) {
    return { ok: false, reason: 'unreachable', page };
  }

  if (await hasVisibleManagerControl(page, code)) return { ok: true, page };

  let probe = await canOpenManagerPage(
    page,
    `${BASE_URL}/group/${encodeURIComponent(code)}/contest/new`,
  );
  page = probe.page;
  if (probe.ok) {
    await gotoCodeforces(page, contestsUrl);
    return { ok: true, page };
  }

  probe = await canOpenManagerPage(page, `${BASE_URL}/group/${encodeURIComponent(code)}/edit`);
  page = probe.page;
  if (probe.ok) {
    await gotoCodeforces(page, contestsUrl);
    return { ok: true, page };
  }

  return { ok: false, reason: 'not-manager', page };
}

/**
 * Confirm the logged-in account can manage the configured group.
 *
 * Codeforces hides manager controls from non-managers, so this checks both the
 * visible controls on the contests page and the manager-only pages themselves.
 * When the configured value looks like a group name, it is resolved to the
 * real group code and that code is returned so it can be saved.
 */
export async function ensureGroupAccess(page, groupCode, { onResolve, handle } = {}) {
  const requested = groupCode.trim();
  let activeCode = requested;
  let result = await probeGroupAccess(page, requested);

  if (!result.ok && result.reason === 'unreachable') {
    const resolved = await resolveGroupCode(result.page, requested, {
      onProgress: onResolve,
      handle,
    });
    if (resolved.code && resolved.code.toLowerCase() !== requested.toLowerCase()) {
      activeCode = resolved.code;
      result = await probeGroupAccess(resolved.page, resolved.code);
      if (result.ok) {
        return {
          code: resolved.code,
          name: resolved.name,
          previousCode: requested,
          page: result.page,
        };
      }
    } else if (resolved.code === null) {
      throw new SessionError(
        `Could not find a group named or coded "${requested}". ` +
          `A group's name is not its URL code: links look like ` +
          `https://codeforces.com/group/AbCd1234/contests. Open the group on ` +
          `Codeforces and use the code from its URL in Settings. If the group is ` +
          `private, make sure this account is a member.`,
      );
    }
  }

  if (result.ok) return { code: activeCode, name: null, page: result.page };

  if (result.reason === 'not-manager') {
    throw new SessionError(
      `Your account can open group "${activeCode}", but it is not a manager there. ` +
        `Ask a group manager to give your account manager rights.`,
    );
  }

  throw new SessionError(`Could not open group "${activeCode}". Check that your account can view it.`);
}
