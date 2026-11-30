import { assignIndices } from '../core/check.js';
import { problemCode } from '../core/keys.js';
import { BASE_URL, gotoCodeforces } from './session.js';

function groupUrl(groupCode, suffix = '') {
  return `${BASE_URL}/group/${encodeURIComponent(groupCode)}${suffix}`;
}

function contestUrl(groupCode, contestId, suffix = '') {
  return groupUrl(groupCode, `/contest/${encodeURIComponent(contestId)}${suffix}`);
}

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
 * Read every participant registered for a contest.
 *
 * Codeforces keeps registrants at `/group/<code>/contestRegistrants/<id>`.
 * Returns `{ page, registrants: [{ handle, rating }] }`; an empty contest has
 * an empty list rather than an error.
 */
export async function readContestRegistrants(page, groupCode, contestId) {
  const id = String(contestId).trim();
  if (!/^\d+$/.test(id)) throw new Error(`Invalid contest id: ${contestId}`);

  const navigation = await gotoCodeforces(
    page,
    groupUrl(groupCode, `/contestRegistrants/${encodeURIComponent(id)}`),
  );
  page = navigation.page;

  if (!isOnGroup(page, groupCode)) {
    throw new Error(`Could not open the registrants page for contest ${id}.`);
  }

  const registrants = await page
    .locator('#pageContent table.registrants tbody tr')
    .evaluateAll((rows) =>
      rows
        .map((row) => {
          const link = row.querySelector('td:nth-child(2) a[href^="/profile/"]');
          const handle = link?.textContent?.trim();
          if (!handle) return null;

          const ratingText = row.querySelector('td:nth-child(3)')?.textContent?.trim() ?? '';
          const ratingMatch = ratingText.match(/\b(\d{3,4})\b/);
          return { handle, rating: ratingMatch ? Number(ratingMatch[1]) : null };
        })
        .filter(Boolean),
    );

  const unique = [...new Map(registrants.map((entry) => [entry.handle.toLowerCase(), entry])).values()];
  return { page, registrants: unique };
}

const SOURCE_HREF = /^\/contest\/(\d+)\/problem\/([^/?#]+)$/;

/**
 * Read the problems currently in a group contest.
 *
 * Each problem carries the letter shown to participants, its name, the hidden
 * editor link (`editHref`) used for deletion, and the original Codeforces
 * problem (`sourceContestId`/`sourceIndex`) used to look up its rating.
 */
export async function readContestProblems(page, groupCode, contestId) {
  const id = String(contestId).trim();
  if (!/^\d+$/.test(id)) throw new Error(`Invalid contest id: ${contestId}`);

  const navigation = await gotoCodeforces(page, contestUrl(groupCode, id));
  page = navigation.page;

  if (!isOnGroup(page, groupCode)) {
    throw new Error(`Could not open contest ${id} in group "${groupCode}".`);
  }

  const problems = await page
    .locator('#pageContent table.problems tbody tr')
    .evaluateAll((rows, sourcePattern) => {
      const sourceRegExp = new RegExp(sourcePattern);
      return rows
        .map((row) => {
          const letterLink = row.querySelector('td.id a');
          const index = letterLink?.textContent?.trim() ?? '';
          const nameLink = row.querySelector('td:nth-child(2) a');
          const name = nameLink?.textContent?.trim() ?? '';

          // Skip the "Add problem" row: it has no letter or name.
          if (!index || !name || !/^[A-Za-z0-9]+$/.test(index)) return null;

          const editHref = row.querySelector('a[href*="/problems/edit/"]')?.getAttribute('href') ?? null;

          let sourceHref = null;
          for (const link of row.querySelectorAll('a[href]')) {
            const href = link.getAttribute('href');
            if (href && sourceRegExp.test(href)) {
              sourceHref = href;
              break;
            }
          }

          const sourceMatch = sourceHref ? sourceHref.match(sourceRegExp) : null;

          return {
            index,
            name,
            editHref,
            sourceHref,
            sourceContestId: sourceMatch ? Number(sourceMatch[1]) : null,
            sourceIndex: sourceMatch ? sourceMatch[2] : null,
          };
        })
        .filter(Boolean);
    }, SOURCE_HREF.source);

  return { page, problems };
}

const PROBLEM_QUERY = /^(\d+)([A-Za-z0-9]+)\s+-\s+/;

/**
 * Read the original Codeforces code of an existing mashup problem.
 *
 * Group contest rows only link to the group copy, so the original problem is
 * hidden. The editor's `problemQuery` field still contains it, e.g.
 * `2039C1 - CodeTON Round 9 ... - Shohag Loves XOR (Easy Version)`.
 */
export async function readProblemSourceCode(page, editHref) {
  if (!editHref) {
    throw new Error('Cannot read a problem source without its editor link.');
  }

  const navigation = await gotoCodeforces(page, `${BASE_URL}${editHref}`);
  page = navigation.page;

  const query = await page.evaluate(() => {
    const field = document.querySelector('#pageContent input[name="problemQuery"]');
    return field?.value ?? '';
  });

  const match = String(query).match(PROBLEM_QUERY);
  if (!match) {
    return { page, code: '', contestId: null, index: null, query };
  }

  return {
    page,
    code: `${match[1]}${match[2]}`,
    contestId: Number(match[1]),
    index: match[2],
    query,
  };
}

async function postGroupMashup(page, groupCode, payload) {
  const result = await page.evaluate(
    async ({ group, data }) => {
      const response = await fetch(`/group/${encodeURIComponent(group)}/data/mashup`, {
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
    },
    { group: groupCode, data: payload },
  );

  if (result.body === null) {
    throw new Error(
      `Codeforces returned an unexpected response (HTTP ${result.status}): ${result.text || 'empty'}`,
    );
  }
  return result.body;
}

async function readEditorMeta(page, groupCode, contestId) {
  const navigation = await gotoCodeforces(page, contestUrl(groupCode, contestId, '/problems/new'));
  page = navigation.page;

  const meta = await page.evaluate(() => {
    const csrf = document.querySelector('#pageContent input[name="csrf_token"]')?.value ?? '';
    const name = document.querySelector('#contestName')?.value ?? '';
    const duration = document.querySelector('#contestDuration')?.value ?? '';
    return { csrf, name, duration };
  });

  if (!meta.csrf) throw new Error('Could not read the Codeforces CSRF token from the problem editor.');
  if (!meta.name) throw new Error('Could not read the contest name from the problem editor.');

  return { page, meta };
}

/**
 * Add problems to an existing mashup.
 *
 * Codeforces' editor resolves a problem code to an internal id with
 * `problemQuery`, then appends the new problems with `saveMashup`. Indices are
 * assigned the same way the page's own JavaScript does it.
 */
export async function addProblemsToContest(page, groupCode, contestId, problems) {
  const id = String(contestId).trim();
  if (!/^\d+$/.test(id)) throw new Error(`Invalid contest id: ${contestId}`);
  if (!Array.isArray(problems) || problems.length === 0) {
    return { page, added: [] };
  }

  const existing = await readContestProblems(page, groupCode, id);
  page = existing.page;
  const indices = assignIndices(existing.problems.map((problem) => problem.index), problems.length);

  const editor = await readEditorMeta(page, groupCode, id);
  page = editor.page;

  const resolved = [];
  for (let position = 0; position < problems.length; position += 1) {
    const problem = problems[position];
    const code = problemCode(problem);
    if (!code) throw new Error(`Problem "${problem.name ?? position + 1}" has no contest id/index.`);

    const response = await postGroupMashup(page, groupCode, {
      action: 'problemQuery',
      problemQuery: code,
      previouslyAddedProblemCount: String(position),
      csrf_token: editor.meta.csrf,
    });

    const found = response.problems?.[0];
    if (!found?.id) {
      throw new Error(`Codeforces could not find problem ${code} (${problem.name ?? 'unknown'}).`);
    }

    resolved.push({ id: found.id, index: indices[position] });
  }

  const saved = await postGroupMashup(page, groupCode, {
    action: 'saveMashup',
    isCloneContest: 'false',
    parentContestId: '',
    parentContestIdAndName: '',
    contestName: editor.meta.name,
    contestDuration: editor.meta.duration,
    contestId: id,
    problemsJson: JSON.stringify(resolved),
    csrf_token: editor.meta.csrf,
  });

  if (saved.success !== true && saved.success !== 'true') {
    const reason =
      saved.comment ?? saved.message ?? saved.error ?? Object.values(saved).join(' ') ?? 'unknown error';
    throw new Error(`Codeforces refused to add the problems: ${reason}`);
  }

  return { page, added: problems, problemsJson: resolved };
}

/**
 * Delete problems from a mashup.
 *
 * Each problem's editor page has a "Delete problem" button that simply posts
 * the form with `action=delete`. We reuse that form, so all CSRF fields and the
 * source problem are sent exactly as the page would.
 */
export async function deleteContestProblems(page, groupCode, contestId, problems) {
  const id = String(contestId).trim();
  if (!/^\d+$/.test(id)) throw new Error(`Invalid contest id: ${contestId}`);

  const deleted = [];

  for (const problem of problems) {
    if (!problem.editHref) {
      throw new Error(`Could not find the editor link for "${problem.name}", so it cannot be removed.`);
    }

    const navigation = await gotoCodeforces(page, `${BASE_URL}${problem.editHref}`);
    page = navigation.page;

    const payload = await page.evaluate(() => {
      const form = document.querySelector('#pageContent form');
      if (!form) throw new Error('The problem editor form is missing.');

      const body = {};
      for (const field of form.querySelectorAll('input, select, textarea')) {
        const name = field.getAttribute('name');
        if (!name) continue;
        if (field.type === 'checkbox') {
          if (field.checked) body[name] = field.value || 'on';
        } else {
          body[name] = field.value;
        }
      }

      body.action = 'delete';
      const action = form.getAttribute('action');
      return { url: new URL(action || location.href, location.href).toString(), body };
    });

    const result = await page.evaluate(
      async ({ url, body }) => {
        const response = await fetch(url, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: new URLSearchParams(body).toString(),
        });
        return { status: response.status };
      },
      payload,
    );

    if (result.status >= 400) {
      throw new Error(`Codeforces refused to remove "${problem.name}" (HTTP ${result.status}).`);
    }

    deleted.push(problem);
  }

  return { page, deleted };
}
