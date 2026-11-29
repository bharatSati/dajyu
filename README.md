# Dajyu

> **Dajyu** is a Codeforces mashup bot: a lightweight, terminal-based CF Mashup Manager.

A lightweight, terminal-based tool that **creates and maintains fair Codeforces mashup contests**. It guarantees that no current participant has solved any selected problem before the contest.

Built with **Node.js**, **Playwright** (authenticated browser automation) and the **Codeforces API**. There is no database and no contest history: Codeforces is the single source of truth.

---

## Table of Contents

1. [Why This Exists](#why-this-exists)
2. [Features](#features)
3. [How It Works (The Core Idea)](#how-it-works-the-core-idea)
4. [Tech Stack](#tech-stack)
5. [Requirements](#requirements)
6. [Installation](#installation)
7. [Configuration](#configuration)
8. [Usage](#usage)
9. [Workflows in Detail](#workflows-in-detail)
10. [The Algorithm](#the-algorithm)
11. [Problem Identity: The Name-Key Rule](#problem-identity-the-name-key-rule)
12. [Project Structure](#project-structure)
13. [Module Reference](#module-reference)
14. [Codeforces API Usage and Rate Limits](#codeforces-api-usage-and-rate-limits)
15. [Browser Automation (Playwright)](#browser-automation-playwright)
16. [AI Analysis (Optional)](#ai-analysis-optional)
17. [Edge Cases and Guarantees](#edge-cases-and-guarantees)
18. [Known Limitations](#known-limitations)
19. [Testing](#testing)
20. [Troubleshooting](#troubleshooting)
21. [Design Principles](#design-principles)
22. [Roadmap](#roadmap)

---

## Why This Exists

Running mashups for a group by hand looks like this:

1. Create a mashup on Codeforces.
2. Add it to the group.
3. Look at who is in the group.
4. For every problem, manually check whether anyone has already solved it.
5. Swap out the bad problems and repeat.

Steps 3–5 are slow and error-prone, and they have to be redone whenever someone new joins. Dajyu automates all of it.

---

## Features

| Feature | Description |
|---|---|
| **Session check** | On startup, verifies you are logged in to the correct Codeforces account and can manage the configured group. |
| **Create mashup** | Picks random problems matching your ratings and tags, using only problems that **no participant has solved**. Creates the mashup, adds it to the group, and returns the link. |
| **Check mashups** | Discovers upcoming mashups in the group, re-fetches the *current* participant list, replaces any problem someone has solved with an unsolved problem of the **same rating**, and verifies the result. |
| **AI analysis** *(optional)* | Ask questions about a mashup's difficulty curve, duration, balance and more. Advisory only: it never changes contests. |
| **Settings** | Handle, group, problem count, per-slot ratings, tags and exclusions, saved locally. |

---

## How It Works (The Core Idea)

The naive approach picks a random problem, checks whether anyone has solved it, and retries on failure. That costs extra API calls for every rejected candidate.

Dajyu turns the problem around:

> **Fetch everything every participant has solved once, put it into a hash set (`banned`), and only ever pick from problems not in that set.**

```
participants ──► user.status (1 call each) ──► banned = Set<problemKey>
problemset.problems (1 call) ──► pool[rating] = all problems − banned
```

After that:

- Checking a problem is `banned.has(key)`, which is **O(1)**.
- A replacement is `pool[rating].pop()`, which is **O(1)** and **guaranteed clean**, so there is no re-checking and no retry loop.

The `banned` set is **rebuilt from scratch on every Create or Check**, so:

- people who joined the group since last time are included automatically, and
- problems solved since last time are caught.

The set lives only in memory and is discarded when the run ends.

**Total API cost per run:** `P + 1` calls (P = number of participants), no matter how many problems or replacements there are.

---

## Tech Stack

| Concern | Choice |
|---|---|
| Runtime | Node.js ≥ 22 (built-in `fetch`) |
| Language | JavaScript (ES modules) |
| Terminal UI | [`@inquirer/prompts`](https://www.npmjs.com/package/@inquirer/prompts) for menus, `chalk` for colour, `ora` for spinners, `cli-table3` for tables |
| Browser automation | [`playwright`](https://playwright.dev/) (system Chrome with persistent context; bundled Chromium fallback) |
| Data source | Codeforces public API (`https://codeforces.com/api/`) |
| Config storage | A single JSON file in the user's home directory |
| Secrets | `.env` file (loaded with `dotenv`) |
| AI (optional) | Groq (`groq-sdk`) with automatic Gemini fallback (`@google/genai`) |
| Tests | `node:test` (built-in) |

---

## Requirements

- Node.js **22 or newer** (required by the current TUI dependencies: `chalk` 6 and `ora` 10)
- Google Chrome installed (recommended). If it is missing, Dajyu falls back to Playwright's bundled Chromium.
- A Codeforces account that is a **manager/admin of the target group** (required to add contests to it)
- Internet access to `codeforces.com`
- *(Optional)* A Groq API key for the Analysis feature (a Gemini key is optional and used as fallback)

---

## Installation

```bash
git clone <your-repo-url> dajyu
cd dajyu
npm install
npx playwright install chromium   # only needed if Google Chrome is not installed
cp .env.example .env              # then fill in optional AI keys
```

Run it:

```bash
npm start
# or, after `npm link`:
dajyu
```

`package.json` (relevant parts):

```json
{
  "name": "dajyu",
  "type": "module",
  "bin": { "dajyu": "./src/index.js" },
  "scripts": {
    "start": "node src/index.js",
    "test": "node --test \"tests/**/*.test.js\""
  },
  "engines": { "node": ">=22" }
}
```

---

## Configuration

Settings are stored at:

```
~/.dajyu/config.json
```

The Playwright browser profile (your logged-in session) is stored at:

```
~/.dajyu/browser-profile/
```

### Environment file (`.env`)

Secrets are **not** stored in `config.json`. They live in a `.env` file in the project root, which is loaded at startup with `dotenv` and is git-ignored:

```bash
cp .env.example .env
```

```dotenv
# .env
GROQ_API_KEY=gsk_...
GEMINI_API_KEY=AIza...
```

Groq is tried first; if it is unavailable, rate-limited, or returns an error, the request is retried with Gemini. Only the variables named by `ai.apiKeyEnv` and `ai.fallbackApiKeyEnv` are read. All non-secret settings (handle, group, ratings, …) stay in `config.json` below.

### Example `config.json`

```json
{
  "handle": "your_handle",
  "groupCode": "AbCdEf1234",
  "participantSource": "groupMembers",
  "problemCount": 5,
  "ratings": [1200, 1400, 1600, 1800, 2000],
  "tags": {
    "include": [],
    "exclude": ["*special", "interactive"]
  },
  "minContestId": 1000,
  "extraHandles": [],
  "ignoreHandles": ["your_handle"],
  "mashup": {
    "titleTemplate": "Practice Mashup #{n}",
    "durationMinutes": 120
  },
  "ai": {
    "enabled": false,
    "provider": "groq",
    "fallbackProvider": "gemini",
    "model": "openai/gpt-oss-120b",
    "fallbackModel": "gemini-3.8-flash",
    "apiKeyEnv": "GROQ_API_KEY",
    "fallbackApiKeyEnv": "GEMINI_API_KEY"
  }
}
```

### Field reference

| Field | Type | Description |
|---|---|---|
| `handle` | string | Your Codeforces handle. Used to verify the browser session. |
| `groupCode` | string | The group's code from its URL: `codeforces.com/group/<groupCode>`. A group **name** (e.g. `chole_bhature`) is also accepted and resolved to the real code on startup. |
| `participantSource` | `"groupMembers"` \| `"registrants"` | Who counts as a participant. `groupMembers` (default) scrapes the group's member list, which naturally covers people who join late. |
| `problemCount` | number | Number of problems per mashup. Must equal `ratings.length`. |
| `ratings` | number[] | Target rating per slot, in order (slot A, B, C…). Ratings are multiples of 100. |
| `tags.include` | string[] | If non-empty, a problem must have **at least one** of these tags. |
| `tags.exclude` | string[] | A problem with **any** of these tags is never picked. `*special` is recommended. |
| `minContestId` | number | Skip very old problems (contest ID below this). Optional. |
| `extraHandles` | string[] | Handles to treat as participants even if they are not group members (e.g. guests). |
| `ignoreHandles` | string[] | Handles whose solves are **not** counted (typically yourself, the setter). |
| `mashup.titleTemplate` | string | Title for new mashups; `{n}` is replaced with the next number found in the group. |
| `mashup.durationMinutes` | number | Mashup duration. |
| `ai.*` | object | Optional AI analysis settings. Groq is the primary provider and Gemini is used automatically if a Groq request fails. API keys are read from the named environment variables and are never stored in the file. |

All settings can be edited from the **Settings** menu inside the tool.

---

## Usage

```
$ dajyu

  Dajyu: CF Mashup Manager
  ✔ Logged in as your_handle
  ✔ Manager access to group AbCdEf1234

? What do you want to do?
❯ Create mashup
  Check upcoming mashups
  Analyse a mashup (AI)
  Settings
  Exit
```

### First run

1. If `handle` or `groupCode` is empty, Dajyu asks for them and saves them to `~/.dajyu/config.json`.
2. The tool opens a Google Chrome window with a persistent profile.
3. If you are not logged in, log in to Codeforces in that window and press **Enter** in the terminal. Keep the browser window open.
4. If the wrong account is logged in, log out, log in with the configured handle, and press **Enter**.
5. The session is saved. Later runs reuse it with no login needed.

---

## Workflows in Detail

### 1. Startup / Session Check

```
load config ─► launch persistent browser ─► open codeforces.com
   ─► read logged-in handle from header
        ├─ none      → prompt "Please log in, then press Enter"
        ├─ mismatch  → prompt "Logged in as X, expected Y. Switch accounts."
        └─ match     → open /group/<code>/contests
                         ├─ manager controls visible → OK
                         ├─ group not found → search your profile's Groups tab
                         │   and the public group directory by name, retry
                         │   with the real code (and save it to config)
                         └─ group opens, controls missing → error: "not a manager"
```

### 2. Create Mashup

```
1. Fetch current participants (group members + extraHandles − ignoreHandles)
2. Build `banned` set   (1 user.status call per participant)
3. Build `pool`         (1 problemset.problems call, filtered)
4. For each slot i: pick = pool[ratings[i]].pop()  (skip if key already used)
5. Show the proposed list → user confirms (or re-rolls)
6. Playwright: create mashup, add problems in order, set title + duration
7. Playwright: add mashup to the group
8. Re-read the mashup's problem list from Codeforces and verify it matches
9. Print the contest link
```

### 3. Check Upcoming Mashups

```
1. Playwright: list the group's contests with their start times
2. Keep only contests that have NOT started (live/finished are never touched)
3. Fetch current participants and build `banned` ONCE for all of them
4. Build `pool` ONCE
5. For each upcoming mashup:
     a. Read its current problem list
     b. For each problem: if banned.has(key) → replace with pool[same rating].pop()
     c. Show a diff (old → new) and confirm
     d. Playwright: apply the replacements
     e. Re-read and verify the final list
6. Print a summary report
```

Because participants are re-fetched on every Check, someone who joined the group yesterday is included in today's check automatically.

**Recommended:** run **Check** shortly before each mashup starts. That shrinks the window in which someone could solve a problem after the check.

### 4. Analyse (AI, optional)

Select a mashup and ask questions in a chat loop. The model receives only structured data computed by the tool (ratings, tags, solve counts, duration). It **cannot** trigger any action.

### 5. Settings

Interactive editor for every field in `config.json`, with validation (e.g. `ratings.length === problemCount`, ratings between 800 and 3500 in steps of 100).

---

## The Algorithm

### Building `banned`

```js
// core/banned.js
import { problemKey } from './keys.js';

export async function buildBanned(handles, cf) {
  const banned = new Set();
  for (const handle of handles) {
    const subs = await cf.userStatus(handle);      // full history, 1 call
    for (const s of subs) {
      if (s.verdict === 'OK') banned.add(problemKey(s.problem));
    }
  }
  return banned;
}
```

### Building the pool

```js
// core/pool.js
import { problemKey } from './keys.js';

export function buildPool(problems, banned, filters) {
  const pool = new Map();          // rating -> Problem[]
  const seen = new Set();          // dedupe Div1/Div2 copies

  for (const p of problems) {
    if (!p.rating) continue;
    const k = problemKey(p);
    if (banned.has(k) || seen.has(k)) continue;
    if (!passesFilters(p, filters)) continue;
    seen.add(k);
    if (!pool.has(p.rating)) pool.set(p.rating, []);
    pool.get(p.rating).push(p);
  }
  for (const list of pool.values()) shuffle(list);  // Fisher–Yates
  return pool;
}
```

### Selecting and replacing

```js
// core/selector.js
export function takeFromPool(pool, rating, used) {
  const list = pool.get(rating) ?? [];
  while (list.length) {
    const p = list.pop();
    const k = problemKey(p);
    if (!used.has(k)) { used.add(k); return p; }
  }
  throw new PoolExhaustedError(rating);
}

export function selectNew(ratings, pool) {
  const used = new Set();
  return ratings.map(r => takeFromPool(pool, r, used));
}

export function repair(current, banned, pool) {
  const used = new Set(current.map(problemKey));
  return current.map(p =>
    banned.has(problemKey(p))
      ? { old: p, new: takeFromPool(pool, p.rating, used) }
      : { old: p, new: p }
  );
}
```

### Complexity

| Step | Time | API calls |
|---|---|---|
| Build `banned` | O(total submissions) | **P** |
| Build `pool` | O(problemset size) | **1** |
| Check one problem | O(1) | 0 |
| Replace one problem | O(1) amortised | 0 |

The only real cost is the rate-limited `user.status` calls (~2 s each). Everything else is instant.

---

## Problem Identity: The Name-Key Rule

**Problems are identified by their normalised name, not only by `contestId + index`.**

The reason: the same problem often appears under several IDs.

| Case | Example | Why ID matching fails |
|---|---|---|
| Div1/Div2 parallel rounds | `1700C` and `1701E` are the same problem | A solve of one looks unrelated to the other |
| Solved in an earlier mashup/gym | Solved `1700C` inside mashup `512345` | `user.status` reports contest `512345`, problem `B` |

The problem **name** is preserved in all of these cases, so:

```js
// core/keys.js
export function problemKey(p) {
  return p.name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
```

The same key is used when **building the pool**, so the tool never selects both copies of a Div1/Div2 problem.

**Trade-off:** two genuinely different problems with identical names will both be treated as "the same". The tool then errs on the safe side: it may replace a problem that didn't strictly need replacing, but it **never** lets a solved problem through.

---

## Project Structure

```
dajyu/
├── src/
│   ├── index.js                 # Entry point: startup checks + main menu loop
│   ├── config/
│   │   ├── paths.js             # ~/.dajyu paths
│   │   └── settings.js          # load / validate / save config.json
│   ├── api/
│   │   └── codeforces.js        # Rate-limited CF API client
│   ├── browser/
│   │   ├── session.js           # Launch persistent context, login/account checks
│   │   ├── group.js             # List group contests, scrape members, add contest to group
│   │   └── mashup.js            # Create mashup, read/edit problem list
│   ├── core/
│   │   ├── keys.js              # problemKey()
│   │   ├── banned.js            # buildBanned()
│   │   ├── pool.js              # buildPool(), filters, shuffle
│   │   ├── selector.js          # selectNew(), repair(), takeFromPool()
│   │   └── participants.js      # Resolve final handle list
│   ├── workflows/
│   │   ├── create.js            # Create Mashup flow
│   │   ├── check.js             # Check Upcoming Mashups flow
│   │   └── analyse.js           # AI analysis flow
│   ├── ai/
│   │   └── analyst.js           # Builds context + calls the LLM (read-only)
│   └── tui/
│       ├── menu.js              # Main menu
│       ├── settingsMenu.js      # Settings editor
│       └── render.js            # Tables, diffs, spinners, colours
├── tests/
│   ├── keys.test.js
│   ├── pool.test.js
│   ├── selector.test.js
│   └── fixtures/                # Sample API responses
├── .env.example                 # Template for local secrets (AI keys)
├── package.json
└── README.md
```

**Layering rule:** `core/` is pure and has no network or browser access, which makes it easy to unit-test. `api/` and `browser/` do I/O. `workflows/` connect the two, and `tui/` only renders and collects input.

---

## Module Reference

### `api/codeforces.js`

| Function | Endpoint | Returns |
|---|---|---|
| `problemsetProblems()` | `problemset.problems` | `{ problems, problemStatistics }` |
| `userStatus(handle)` | `user.status?handle=` | All submissions of a user |
| `userInfo(handles)` | `user.info?handles=` | Validates that handles exist (batched, up to ~700 per call) |

All calls go through one queue that enforces **≥ 2 s between requests**. On HTTP 503 or the "Call limit exceeded" message, the client retries with exponential backoff (up to 5 tries).

### `browser/session.js`

| Function | Purpose |
|---|---|
| `openSession()` | `chromium.launchPersistentContext(profileDir, { headless: false })` |
| `getLoggedInHandle(page)` | Reads the handle from the header; `null` if logged out |
| `ensureCorrectAccount(page, handle)` | Loops with prompts until the right account is logged in |
| `ensureGroupAccess(page, groupCode)` | Confirms manager controls are present; resolves a group name to its real code and returns `{ code, name, page }` |
| `resolveGroupCode(page, name)` | Searches your profile's Groups tab (`/groups/with/<handle>`) then the public group directory for an exact name/code match |

### `browser/group.js`

| Function | Purpose |
|---|---|
| `listGroupContests(page, groupCode)` | `[{ id, title, startTime, phase }]` |
| `getGroupMembers(page, groupCode)` | All member handles (handles pagination) |
| `addContestToGroup(page, groupCode, contestId)` | Adds a mashup to the group |

### `browser/mashup.js`

| Function | Purpose |
|---|---|
| `createMashup(page, { title, durationMinutes, problems })` | Creates the mashup, returns its contest ID |
| `readMashupProblems(page, contestId)` | Current problem list, in order |
| `replaceProblems(page, contestId, replacements)` | Applies old → new swaps, keeping slot order |

### `core/participants.js`

```
final = (groupMembers or registrants) ∪ extraHandles − ignoreHandles
```

Handles are lower-cased and de-duplicated. Unknown or renamed handles are reported and skipped. A handle that cannot be fetched **aborts the run** rather than silently weakening the guarantee.

---

## Codeforces API Usage and Rate Limits

- Codeforces allows roughly **1 request per 2 seconds**. The client enforces this globally.
- Typical runtimes for building `banned`:

| Participants | Approx. time |
|---|---|
| 10 | ~20 s |
| 30 | ~1 min |
| 60 | ~2 min |

- `problemset.problems` is a single large response (~10k problems), fetched once per run.
- When checking several mashups in one run, `banned` and `pool` are built **once** and shared.

### Private group contests

Mashups in a private group are generally **not visible** through public API methods such as `contest.list`. The tool therefore discovers contests, start times and members by **scraping the group pages with the logged-in browser session**. The public API is used only for public data (problemset, user submissions).

---

## Browser Automation (Playwright)

- Uses a **persistent context**, so your login survives between runs. Credentials are never stored by the tool.
- Prefers **installed Google Chrome** over Playwright's bundled Chromium and removes the automation flag, because Codeforces' bot check blocks the bundled/headless browser. Headed mode is required for the same reason.
- Waits for the "security verification" interstitial to clear before reading the page. If it does not clear, complete it in the browser window.
- Runs **headed** by default, so you can see what's happening and log in when needed. Headless mode can be enabled once the session is stable.
- Selectors are kept in one place per module so Codeforces UI changes are easy to fix.
- Every write action (create, add to group, replace) is followed by a **read-back verification**. If what's on Codeforces doesn't match what was intended, the tool reports the mismatch and stops.
- Write actions always show a **confirmation prompt** first.

---

## AI Analysis (Optional)

**Purpose:** advice only. The AI never creates, edits or replaces anything.

**Providers:** Groq (`openai/gpt-oss-120b` by default) is the primary provider. If a Groq request fails, the tool automatically retries with Gemini (`gemini-3.8-flash` by default). Both the model IDs and the environment variable names are configurable under `ai` in `config.json`.

The model is given a compact JSON summary:

```json
{
  "title": "Practice Mashup #12",
  "durationMinutes": 120,
  "participants": 24,
  "problems": [
    { "slot": "A", "rating": 1200, "tags": ["greedy", "math"], "globalSolvedCount": 41230 },
    { "slot": "B", "rating": 1400, "tags": ["constructive algorithms"], "globalSolvedCount": 18402 }
  ]
}
```

Example questions:

- Is the rating distribution balanced?
- How long should this contest last?
- Is the difficulty progression reasonable?
- How many problems fit a 90-minute contest?
- What would you improve?

To enable it, set `ai.enabled = true` and put the Groq API key in `.env` as `GROQ_API_KEY`. Add `GEMINI_API_KEY` too if you want the fallback to be available.

---

## Edge Cases and Guarantees

| Situation | Behaviour |
|---|---|
| Participant joined after the mashup was created | Included, because participants are re-fetched on every Check. |
| Participant solved a problem after the last Check | Caught on the next Check. |
| Same problem in Div1 and Div2 | Treated as one problem (name key). |
| Problem solved inside an old mashup/gym | Caught (name key). |
| Mashup is live or finished | **Never modified.** |
| Duplicate problem across slots | Prevented with a `used` set. |
| No unsolved problem left at a rating | Clear `PoolExhaustedError` naming the rating. Nothing is changed for that mashup. |
| Handle doesn't exist / was renamed | Reported. The run aborts so the guarantee isn't silently weakened. |
| API rate limit / 503 | Automatic backoff and retry. |
| Wrong account logged in | Startup blocks until the correct account is logged in. |
| Replacement fails mid-way on Codeforces | Read-back shows the actual state. Re-running Check is safe (idempotent). |

**The guarantee:** at the moment a Check finishes, no problem in an upcoming mashup has an accepted submission from any current participant, as reported by the Codeforces API.

---

## Known Limitations

- **Check-to-start gap.** Someone can solve a problem after the last Check. Run Check close to start time.
- **Only accepted verdicts count.** A participant who *attempted* a problem without solving it is not banned. This could become a setting later.
- **Name collisions.** Rarely, unrelated problems share a name and both get banned. This is safe, just slightly conservative.
- **Seen but not submitted.** The tool cannot know whether someone *read* a problem or its editorial without submitting.
- **UI changes.** Playwright selectors may need updates if Codeforces changes its pages.
- **Rate limits** make very large groups (100+) slow to check, at roughly 2 s per participant.

---

## Testing

```bash
npm test
```

- `core/` modules are pure and tested against fixtures in `tests/fixtures/`. No network is needed.
- Key test cases:
  - `problemKey` normalises whitespace, case and Unicode.
  - Div1/Div2 duplicates collapse to one pool entry.
  - `repair()` replaces only banned problems and keeps the original rating and slot order.
  - No duplicates across slots.
  - `PoolExhaustedError` is thrown when a rating runs out.
  - Tag include/exclude filters.
- Browser modules are tested manually against a **throwaway test group**. Don't point development runs at your real group.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "No manager access to group" | Make sure your account is a manager of the group and `groupCode` is correct. |
| "Could not find a group named or coded …" | A group's **name** is not its URL **code**. Open the group on Codeforces and copy the code from `codeforces.com/group/<code>/…` into `groupCode`. If the group is private, this account must be a member. |
| Stuck on "Performing security verification" | Complete the check in the browser window. Make sure Google Chrome is installed (Dajyu uses it instead of bundled Chromium), keep the browser headed, and avoid VPN/datacenter IPs. If it keeps looping, close Dajyu and delete `~/.dajyu/browser-profile/`, then log in again. |
| Login keeps being requested | Delete `~/.dajyu/browser-profile/` and log in again. |
| "Call limit exceeded" repeatedly | Another tool is using the API from your IP. Wait a minute and retry. |
| `PoolExhaustedError` at a rating | Loosen tag filters, lower `minContestId`, or pick a nearby rating. |
| Playwright can't find an element | Codeforces UI likely changed. Update the selector in the relevant `browser/*.js` file. |

---

## Design Principles

1. **Codeforces is the source of truth.** No database and no contest history: everything is read fresh.
2. **Deterministic, rule-based core.** Selection and validation are plain code. AI never makes decisions.
3. **Fetch once, look up in O(1).** One `banned` set per run instead of checking candidates one by one.
4. **Safe by default.** When unsure (name collisions, unreachable handles), err toward fairness.
5. **Verify every write.** Read back from Codeforces after each change.
6. **Keep it small.** No background workers, servers or infrastructure.

---

## Roadmap

- [ ] Option to ban **attempted** (not just solved) problems
- [ ] Seeded randomness for reproducible selections (`--seed`)
- [ ] Headless mode once the session is established
- [ ] Optional incremental per-handle solve cache to speed up large groups
- [ ] Export a mashup summary (Markdown) for posting in the group