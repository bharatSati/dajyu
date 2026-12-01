# Dajyu

> **Dajyu** is a Codeforces mashup bot: a lightweight, terminal-based CF Mashup Manager.

A lightweight, terminal-based tool that **creates, schedules and maintains Codeforces mashup contests**. Create builds an empty mashup, adds it to the configured group and schedules it at 23:00 local time (or the next day if 23:00 has passed). Check then reads the contest's participants (registrants or group members) *and the contest creator*, builds a ban hash from their solves, and reconciles the contest to the exact rating slots you configured.

Built with **Node.js**, **Playwright** (authenticated browser automation) and the **Codeforces API**. There is no database and no contest history: Codeforces is the single source of truth.

<p align="center">
  <img src="https://raw.githubusercontent.com/bharatSati/dajyu/main/docs/screenshots/ui_dajyu.png" alt="Dajyu main menu: framed banner, session rail and four actions" width="900">
</p>

<p align="center"><em>The Dajyu terminal HUD: framed banner, live session rail and the main menu.</em> · <a href="#2-create-mashup">Create demo</a> · <a href="#3-check-mashups">Check demo</a></p>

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
11. [Problem Identity: Exact Code First](#problem-identity-exact-code-first)
12. [Project Structure](#project-structure)
13. [Module Reference](#module-reference)
14. [Codeforces API Usage and Rate Limits](#codeforces-api-usage-and-rate-limits)
15. [Browser Automation (Playwright)](#browser-automation-playwright)
16. [Edge Cases and Guarantees](#edge-cases-and-guarantees)
17. [Known Limitations](#known-limitations)
18. [Testing](#testing)
19. [Troubleshooting](#troubleshooting)
20. [Design Principles](#design-principles)
21. [Roadmap](#roadmap)

---

## Why This Exists

Running mashups for a group by hand looks like this:

1. Create a mashup on Codeforces.
2. Add it to the group.
3. Set its start time.
4. Later, keep the problem set fair: check who has solved what and swap problems.

Dajyu automates creation, adding, scheduling and the fairness check. Create makes the empty contest; Check reads the contest's participants (or the group's members), bans the problems they have already solved, and reconciles the problem set to the configured rating multiset.

---

## Features

| Feature | Description |
|---|---|
| **Session check** | On startup, verifies you are logged in to the correct Codeforces account and can manage the configured group. |
| **Create mashup** | Creates an **empty** mashup (no problems yet), adds it to the group, schedules it at 23:00 local time (today or tomorrow if 23:00 has passed), and returns the group link to share. No `user.status` calls are made. |
| **Check mashups** | Reads the chosen mashup's **registrants (or group members) plus the contest creator**, builds the ban hash from their accepted submissions (keeping each problem's rating), and reconciles the contest to the **exact rating multiset** in `DAJYU_RATINGS`: clean problems are kept first, solved problems are replaced only when no clean duplicate fits, unrequested ratings and surplus slots are removed, and every remaining missing rating is filled. Then verifies the result. |
| **Settings** | Interactive editor for the essentials in `.env`: handle, group, participant source, problem slots, tags, and mashup title/duration/start time. Group can be picked from the account's own Codeforces groups. Problem slots are edited one row at a time (add, change rating, delete); there is no separate slot-count field. Advanced filters (preferred contest, fill missing, minimum contest id, extra/ignored handles) stay editable directly in `.env`. Changes are written without touching comments or secrets. Most apply immediately; handle/group changes lock Create and Check until Dajyu is restarted. |

---

## How It Works (The Core Idea)

Create is intentionally cheap. It reads the group contest list (to compute `{n}`), creates an **empty** mashup, adds it to the group, and sets its start time. It does **not** download the problemset or scan anybody's submissions.

The fairness engine — used by Check — works differently:

> **Fetch everything once, put it into a hash set (`banned`), and only ever pick from problems not in that set.**

```
participants ──► user.status (1 call each) ──► banned = exact code + (name, rating) alias
problemset.problems (1 call) ──► pool[rating] = all problems − banned
```

After that:

- Checking a problem is `isBanned(banned, problem)`, which is **O(1)** (exact code, then name+rating alias).
- The ban hash also stores each solved problem's **rating**, so a banned problem is replaced by a clean problem of the same difficulty.
- A replacement is `pool[rating].pop()`, which is **O(1)** and **guaranteed clean**, so there is no re-checking and no retry loop.
- Distinct problems that share a title are **not** conflated. A same-titled problem with another rating stays in the pool, and only the exact solved copy (or its same-name, same-rating Div1/Div2 copy) is banned.

The ban hash is rebuilt from scratch on every Check, from the contest's **current participants** — registrants or group members, depending on `DAJYU_PARTICIPANT_SOURCE` — plus the contest creator (`DAJYU_HANDLE`), so people who registered since last time and the creator's own solves are included automatically and newly solved problems are caught. The creator is always included even though a manager normally does not appear in the registrants list. It lives only in memory and is discarded when the run ends.

**API cost for a fairness run:** `P + 1` calls (P = number of participants), no matter how many problems or replacements there are. **Create currently costs 0 API calls.**

---

## Tech Stack

| Concern | Choice |
|---|---|
| Runtime | Node.js ≥ 22 (built-in `fetch`) |
| Language | JavaScript (ES modules) |
| Terminal UI | [`@inquirer/prompts`](https://www.npmjs.com/package/@inquirer/prompts) for menus, `chalk` for colour, `ora` for spinners, and a small ANSI-width-safe renderer for the framed HUD, plan box and result panels |
| Browser automation | [`playwright`](https://playwright.dev/) (system Chrome with persistent context; bundled Chromium fallback) |
| Data source | Codeforces public API (`https://codeforces.com/api/`) |
| Config storage | `.env` for defaults, with `~/.dajyu/config.json` as a fallback |
| Secrets | `.env` file (loaded with `dotenv`) |
| Tests | `node:test` (built-in) |

---

## Requirements

- Node.js **22 or newer** (required by the current TUI dependencies: `chalk` 6 and `ora` 10)
- Google Chrome installed (recommended). If it is missing, Dajyu falls back to Playwright's bundled Chromium.
- A Codeforces account that is a **manager/admin of the target group** (required to add contests to it)
- Internet access to `codeforces.com`

---

## Installation

```bash
git clone <your-repo-url> dajyu
cd dajyu
npm install
npx playwright install chromium   # only needed if Google Chrome is not installed
cp .env.example .env              # then set your handle, group and mashup defaults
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

Dajyu reads its defaults from `.env` first. Anything missing there falls back to `~/.dajyu/config.json`, then to the built-in defaults in `src/config/settings.js`. **Environment values always win**, so `.env` is the file to edit day to day.

The **Settings** menu edits those `.env` values for you. It updates only the keys you change, keeps existing comments and unrelated variables (including API keys), and applies most new defaults to the running session immediately. The **Group** field lists every group on the logged-in account (including private groups) so you can pick one instead of typing its code. Handle and group changes are the exception to live updates: the browser session is verified once at startup, so Dajyu locks Create and Check and asks you to exit and restart.

The Playwright browser profile (your logged-in session) is stored at:

```
~/.dajyu/browser-profile/
```

### Environment file (`.env`)

`.env` is loaded at startup with `dotenv` and is git-ignored:

```bash
cp .env.example .env
```

```dotenv
# .env — copied from .env.example, then fill in the two required values
DAJYU_HANDLE=your_cf_handle
DAJYU_GROUP=your_group_name

DAJYU_PARTICIPANT_SOURCE=registrants
DAJYU_CHECK_CONTEST=
DAJYU_CHECK_FILL_MISSING=true
DAJYU_RATINGS=800,900,1000,1100,1200,1300,1400,1500,1600,1700
DAJYU_PROBLEM_COUNT=10
DAJYU_INCLUDE_TAGS=
DAJYU_EXCLUDE_TAGS=*special,interactive
DAJYU_MIN_CONTEST_ID=1000
DAJYU_EXTRA_HANDLES=
DAJYU_IGNORE_HANDLES=

DAJYU_TITLE_TEMPLATE="Practice Mashup #{n}"
DAJYU_DURATION_MINUTES=120
DAJYU_START_TIME=23:00
```

`DAJYU_HANDLE` and `DAJYU_GROUP` are the only values you must fill in. Everything else has a working default; see [`.env.example`](.env.example) for the commented template and the advanced overrides.

Only the essentials appear in the **Settings** menu. `DAJYU_CHECK_CONTEST`, `DAJYU_CHECK_FILL_MISSING`, `DAJYU_MIN_CONTEST_ID`, `DAJYU_EXTRA_HANDLES` and `DAJYU_IGNORE_HANDLES` are advanced overrides that stay editable in `.env` / `~/.dajyu/config.json`.

| Variable | Default | Description |
|---|---|---|
| `DAJYU_HANDLE` | *(required)* | Codeforces handle that must be logged in. If the browser is logged in as someone else, Dajyu warns and waits for you to switch. It is also always included in Check's ban hash, because the contest creator usually does not appear in the registrants list. |
| `DAJYU_GROUP` | *(required)* | Group **name** or URL code. Names are resolved to the real code (e.g. `3VfsRQbsMi`) on startup. |
| `DAJYU_PARTICIPANT_SOURCE` | `registrants` | `registrants` (the contest's own registrants) or `groupMembers`. The creator (`DAJYU_HANDLE`) is always added on top. Used by Check. |
| `DAJYU_CHECK_CONTEST` | *(empty)* | **Advanced.** Contest to check. Accepts a contest id or part of a title. Check always shows a picker with every **upcoming** contest, newest first, with the latest selected by default. A configured contest is pre-selected only if it is still upcoming; a started or unknown value is ignored with a warning. |
| `DAJYU_CHECK_FILL_MISSING` | `true` | **Advanced.** Add problems until the mashup reaches `DAJYU_PROBLEM_COUNT`. Set `false` to leave missing slots empty. |
| `DAJYU_RATINGS` | `800,900,1000,1100,1200,1300,1400,1500,1600,1700` | Problem-selection defaults: the required rating multiset, one rating per slot, comma separated. Duplicates mean multiple slots at that rating. Not used by Create (which adds no problems). |
| `DAJYU_PROBLEM_COUNT` | `10` | Number of problems for problem selection. Must equal the number of ratings; leave empty to follow `DAJYU_RATINGS`. Check keeps exactly this rating multiset. |
| `DAJYU_INCLUDE_TAGS` | *(empty)* | If set, a problem must have at least one of these tags. |
| `DAJYU_EXCLUDE_TAGS` | `*special,interactive` | A problem with any of these tags is never picked. |
| `DAJYU_MIN_CONTEST_ID` | `1000` | **Advanced.** Skip problems older than this contest id. |
| `DAJYU_EXTRA_HANDLES` | *(empty)* | **Advanced.** Extra handles included by the fairness/Check flow. |
| `DAJYU_IGNORE_HANDLES` | *(empty)* | **Advanced.** Handles removed from the fairness/Check participant list. |
| `DAJYU_TITLE_TEMPLATE` | `Practice Mashup #{n}` | New mashup title. Placeholders: `{n}`, `{date}` (scheduled start date), `{group}`, `{handle}`. |
| `DAJYU_DURATION_MINUTES` | `120` | Mashup duration in minutes. |
| `DAJYU_START_TIME` | `23:00` | Local 24-hour start time. If it has passed today, the mashup is scheduled for tomorrow. |

### Fallback `config.json`

`~/.dajyu/config.json` still exists for values that are not set in `.env` and for the Settings menu. A typical file:

```json
{
  "handle": "your_handle",
  "groupCode": "AbCdEf1234",
  "participantSource": "registrants",
  "problemCount": 10,
  "ratings": [800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700],
  "tags": { "include": [], "exclude": ["*special", "interactive"] },
  "minContestId": 1000,
  "extraHandles": [],
  "ignoreHandles": [],
  "check": { "contest": "", "fillMissing": true },
  "mashup": { "titleTemplate": "Practice Mashup #{n}", "durationMinutes": 120, "startTime": "23:00" }
}
```

### Field reference

| `.env` | `config.json` | Type | Description |
|---|---|---|---|
| `DAJYU_HANDLE` | `handle` | string | Your Codeforces handle. Used to verify the browser session and as the `{handle}` title placeholder. |
| `DAJYU_GROUP` | `groupCode` | string | The group's code from its URL: `codeforces.com/group/<groupCode>`. A group **name** (e.g. `my_group_name`) is also accepted and resolved to the real code on startup. |
| `DAJYU_PARTICIPANT_SOURCE` | `participantSource` | `"registrants"` \| `"groupMembers"` | Who counts as a participant during Check. Defaults to the contest's registrants. The creator (`handle`) is always included on top. |
| `DAJYU_CHECK_CONTEST` | `check.contest` | string | **Advanced.** Preferred contest. Check always lists the upcoming group contests (latest first, latest selected by default); a configured id/title is pre-selected only if it is still upcoming. |
| `DAJYU_CHECK_FILL_MISSING` | `check.fillMissing` | boolean | **Advanced.** Fill the contest up to `problemCount` when it has fewer problems. Set `false` to leave missing slots empty. |
| `DAJYU_PROBLEM_COUNT` | `problemCount` | number | Number of problems for problem selection. Must equal `ratings.length`; the Settings slot editor rewrites it automatically. Check enforces exactly this rating multiset (kept, replaced or filled); Create does not add problems. |
| `DAJYU_RATINGS` | `ratings` | number[] | Target rating per slot, comma separated. Duplicates mean multiple slots at that rating. The order is display only: Check matches it as a multiset, so slots never depend on contest position. Ratings are multiples of 100 from 800 to 3500. |
| `DAJYU_INCLUDE_TAGS` | `tags.include` | string[] | If non-empty, a problem must have **at least one** of these tags. |
| `DAJYU_EXCLUDE_TAGS` | `tags.exclude` | string[] | A problem with **any** of these tags is never picked. `*special` is recommended. |
| `DAJYU_MIN_CONTEST_ID` | `minContestId` | number | **Advanced.** Skip very old problems (contest ID below this). Optional. |
| `DAJYU_EXTRA_HANDLES` | `extraHandles` | string[] | **Advanced.** Extra handles included by the fairness/Check flow (e.g. guests). |
| `DAJYU_IGNORE_HANDLES` | `ignoreHandles` | string[] | **Advanced.** Handles whose solves are **not** counted during Check. |
| `DAJYU_TITLE_TEMPLATE` | `mashup.titleTemplate` | string | Title for new mashups. `{n}` is the next number, `{date}` is the scheduled start date, plus `{group}` and `{handle}`. |
| `DAJYU_DURATION_MINUTES` | `mashup.durationMinutes` | number | Mashup duration in minutes. |
| `DAJYU_START_TIME` | `mashup.startTime` | string | Local 24-hour start time (`HH:MM`). Today if still ahead, otherwise tomorrow. |

Use **Settings** in the main menu to edit these values interactively, or edit `.env` / `~/.dajyu/config.json` directly. The menu writes to `.env`, so its changes win over `config.json`.

---

## Usage

```
$ dajyu

  ╭─ ◆ DAJYU ───────────────────────────────────────────────╮
  │                                                         │
  │  ██████╗  █████╗      ██╗██╗   ██╗██╗   ██╗             │
  │  ██╔══██╗██╔══██╗     ██║╚██╗ ██╔╝██║   ██║             │
  │  ██║  ██║███████║     ██║ ╚████╔╝ ██║   ██║             │
  │  ██║  ██║██╔══██║██   ██║  ╚██╔╝  ██║   ██║             │
  │  ██████╔╝██║  ██║╚█████╔╝   ██║   ╚██████╔╝             │
  │  ╚═════╝ ╚═╝  ╚═╝ ╚════╝    ╚═╝    ╚═════╝              │
  │                                                         │
  │  ▰▰▰▰▰▰▰▰▰▰  SYS │ ONLINE  ·  codeforces mashup manager │
  │  fair by construction  ·  terminal HUD                  │
  │                                                         │
  ╰─────────────────────────────────────────────────────────╯

  ▌ ● your_handle   ·   ◈ your group (AbCdEf1234)   ·   ▰ Google Chrome

  ▌ ◈ [MAIN MENU]  ·  choose an action
  ▌ What do you want to do?
❯ +  Create a mashup
  ✓  Check a mashup
  ◇  Settings
  ✕  Exit
```

Select **Settings** to change the defaults that live in `.env`:

```text
  ▌ ◈ [SETTINGS]  ·  .env defaults
  ▌ Which settings?
❯ Account & group     your_cf_handle  ·  your_group_name
  Check fairness      contest registrants
  Problem selection   10 slots  ·  2 excluded tag(s)
  Mashup defaults     120 min  ·  starts 23:00
  →  Back to main menu
```

Selecting **Group** shows the account's Codeforces groups (current one marked); Dajyu verifies manager access before saving the new code.

**Problem selection → Problem slots** manages one row per problem:

```text
  ▌ ◈ [PROBLEM SLOTS]  ·  10 slots
  ▌ Edit a problem slot:
❯ Slot  1  800
  Slot  2  900
  ...
  +  Add slot
  →  Back to problem selection
```

- Select a slot to change its rating or delete it.
- Ratings are chosen from a palette (800–3500, steps of 100), so an invalid rating cannot be typed.
- **Add slot** appends one slot; delete a slot to reduce the count. There is no separate "Set slot count" option.
- Each change writes both `DAJYU_RATINGS` and `DAJYU_PROBLEM_COUNT` immediately.

Changing **Handle** or **Group** locks the main menu until restart:

```text
  ▌ ◈ [MAIN MENU]  ·  restart required
  ▌ What do you want to do?
- +  Create a mashup restart required
- ✓  Check a mashup restart required
❯ ◇  Settings
  ✕  Exit and restart
```

### Navigation

- Menus show a muted **→ Back** row wherever there is a parent screen.
- Press **Esc** to back out of a text input without saving, or as a shortcut for the Back row in a menu.
- **Ctrl+C** still exits Dajyu.
- Create's confirmation and Check's contest/apply prompts also have a Back row, so cancelling returns to the main menu instead of exiting.

### First run

1. Dajyu loads `.env` and `~/.dajyu/config.json`. If `DAJYU_HANDLE` or `DAJYU_GROUP` is missing everywhere, it asks for them and saves them to `~/.dajyu/config.json`.
2. The tool opens a Google Chrome window with a persistent profile.
3. If you are not logged in, log in to Codeforces in that window and press **Enter** in the terminal. Keep the browser window open.
4. If the logged-in handle does not match `DAJYU_HANDLE`, Dajyu prints a warning and waits. Switch accounts in the browser, then press **Enter**.
5. The session is saved. Later runs reuse it with no login needed.

---

## Workflows in Detail

### 1. Startup / Session Check

```
load .env (wins) ─► merge config.json ─► launch persistent browser ─► open codeforces.com
   ─► read logged-in handle from header
        ├─ none      → prompt "Please log in, then press Enter"
        ├─ mismatch  → warn "Logged in as X, expected Y", wait for Enter
        └─ match     → open /group/<code>/contests
                         ├─ manager controls visible → OK
                         ├─ group not found → search your profile's Groups tab
                         │   and the public group directory by name, retry
                         │   with the real code (and save it to config)
                         └─ group opens, controls missing → error: "not a manager"
```

### 2. Create Mashup

```
1. Read the group's existing contests (for {n})
2. Compute the title from DAJYU_TITLE_TEMPLATE
3. Compute the start: DAJYU_START_TIME today, or tomorrow if that time passed
4. Show title / duration / start / group and confirm
5. Playwright: Gym → Mashups → "Create Mashup Contest"
6. Create the mashup with an empty problem list
7. Add it to the group
8. Set the start time on the group's contest edit page
9. Print the group contest link
```

The mashup is deliberately **empty**: Codeforces lets you create it first and add problems later from the contest editor. That keeps Create fast and avoids the `user.status` / problemset work.

`{date}` in the title uses the **scheduled** start date, so an after-23:00 run gets tomorrow's date. If Codeforces does not show the "Create Mashup Contest" button, the account is not yet eligible to create mashups (usually three rated contests are required); Dajyu reports this instead of failing on a missing selector.

The final line is the shareable link:

```
https://codeforces.com/group/<groupCode>/contest/<contestId>
```

<p align="center">
  <a href="https://github.com/bharatSati/dajyu/raw/main/docs/demo/create_demo.mp4">
    <img src="https://raw.githubusercontent.com/bharatSati/dajyu/main/docs/demo/create_demo.gif" alt="Create demo — animated preview" width="900">
  </a>
</p>

<p align="center"><em>Create demo — empty mashup → added to the group → scheduled → shareable link. <a href="https://github.com/bharatSati/dajyu/raw/main/docs/demo/create_demo.mp4">Full-quality MP4</a></em></p>

### 3. Check Mashups

```
1. Playwright: list the group's contests with their start times
2. Always show the upcoming contests (newest first) and let you pick one; the
   latest is selected by default. A configured DAJYU_CHECK_CONTEST only changes
   which upcoming contest starts highlighted
3. Refuse to touch a contest that has already started
4. Read that contest's registrants (or group members, if configured)
5. Always add the contest creator (the logged-in `DAJYU_HANDLE`), because a
   manager normally does not appear in the registrants list
6. Build `banned` ONCE for all of them; each entry keeps the exact code and rating
7. Download the problemset and build `pool` ONCE
8. Read the contest's current problems; resolve each exact source code (reading
   the editor when a title is shared by several problems) and look up its rating
9. Hash `DAJYU_RATINGS` into a required rating multiset (duplicates = slots)
10. Walk the current problems in contest order:
    - rating still has a free slot and the problem is clean → KEEP it
    - rating still has a free slot but the problem was solved → REPLACE at the
      same rating (clean problems are preferred, so a clean duplicate is kept
      instead whenever one exists)
    - rating has no free slot (or is not in the settings) → REMOVE it
11. Every rating slot still empty in the multiset is filled with a problem of
    exactly that rating (the fill order is randomised; slot position is irrelevant)
12. Show the plan (KEEP / REPLACE / REMOVE / ADD) and confirm
13. Playwright: delete the removed/replaced problems, add the replacements and fills
14. Re-read the contest and verify the final list matches the plan
15. Print the contest link
```

Check is **idempotent**: running it again after it finished finds nothing left to replace. A contest with no registrants yet is still filled up to the intended problem count; only the creator's solves can be banned at that point.

**Recommended:** run **Check** shortly before each mashup starts. That shrinks the window in which someone could solve a problem after the check.

<p align="center">
  <a href="https://github.com/bharatSati/dajyu/raw/main/docs/demo/check_demo.mp4">
    <img src="https://raw.githubusercontent.com/bharatSati/dajyu/main/docs/demo/check_demo.gif" alt="Check demo — animated preview" width="900">
  </a>
</p>

<p align="center"><em>Check demo — pick an upcoming contest, review the KEEP / REPLACE / REMOVE / ADD plan, then apply. <a href="https://github.com/bharatSati/dajyu/raw/main/docs/demo/check_demo.mp4">Full-quality MP4</a></em></p>

### 4. Settings

```
1. Pick a category: account, check fairness, problem selection or mashup
2. Pick a setting and enter its new value (Esc backs out of the field)
3. Validate it immediately (integers, HH:MM, required fields)
4. Update only that key in `.env`, preserving comments, order and secrets
5. Refresh the in-memory config so the next action uses the new default
6. For a handle/group change, lock Create and Check until Dajyu is restarted
```

Most changes apply live. Only **Handle** and **Group** need a restart, because the browser session and manager permissions were verified once at startup. Changing either one writes the new value immediately, disables Create and Check, and relabels Exit as **Exit and restart**. If you change it back to the original value before restarting, the lock clears.

**Group** opens a list of the account's Codeforces groups (private groups included) and verifies manager access before saving. **Problem slots** replaces the old comma-separated ratings editor: every problem is a row, and you can change its rating from a fixed palette, delete it, or add a slot. Ratings are always valid multiples of 100 between 800 and 3500, and every change rewrites both `DAJYU_RATINGS` and `DAJYU_PROBLEM_COUNT` so the two can never drift apart. Check treats that list as the **exact required rating multiset**: contest problems of an unwanted rating or beyond the allowed count are removed, clean duplicates are preferred over replacing solved ones, and every missing rating is filled.

Advanced options that are not in the menu (preferred contest, fill missing, minimum contest id, extra/ignored handles) can still be set directly in `.env` or `~/.dajyu/config.json`.

---

## The Algorithm

This section describes the **fairness engine** used by Check. Create does not run it, because it creates an empty mashup.

### Building `banned`

```js
// core/banned.js
import { problemKey, problemSourceCode } from './keys.js';

export async function buildBanned(handles, cf) {
  const banned = createBanned();                   // codes + aliases + unknownNames
  for (const handle of handles) {
    const subs = await cf.userStatus(handle);      // full history, 1 call
    for (const s of subs) {
      if (s.verdict === 'OK') addBanned(banned, s.problem);
    }
  }
  return banned;
}
```

A solved problem is stored by its **exact code** (`contestId + index`). If the
rating is known, `normalised name + rating` is also stored as an alias, so a
Div1/Div2 or mashup copy is banned too. A same-titled problem with a different
rating is not affected. When the rating is unknown, the title is banned
conservatively because the exact copy in the rated pool cannot be identified.

### Building the pool

```js
// core/pool.js
import { isBanned } from './banned.js';
import { problemCode, problemKey } from './keys.js';

export function buildPool(problems, banned, filters) {
  const pool = new Map();          // rating -> Problem[]
  const seen = new Set();          // exact codes already added

  for (const p of problems) {
    if (!p.rating) continue;
    if (isBanned(banned, p)) continue;                  // solved (code or name+rating)
    const identity = problemCode(p) || problemKey(p);   // dedupe exact copies only
    if (seen.has(identity)) continue;
    if (!passesFilters(p, filters)) continue;
    seen.add(identity);
    if (!pool.has(p.rating)) pool.set(p.rating, []);
    pool.get(p.rating).push(p);
  }
  for (const list of pool.values()) shuffle(list);  // Fisher–Yates
  return pool;
}
```

Because the pool is de-duplicated by exact code, two **distinct** problems that
share a title can both stay available. `takeFromPool()` still uses a name-based
`used` set, so a single contest never receives two problems with the same title.

### Selecting and replacing

```js
// core/check.js
export function planCheck({
  current,
  banned,
  pool,
  desiredRatings,
  problemCount = desiredRatings.length,
  fillMissing = true,
}) {
  // Settings ratings are the required multiset: [1200,1300,1300] means two 1300s.
  const required = new Map();
  for (const rating of desiredRatings) {
    required.set(rating, (required.get(rating) ?? 0) + 1);
  }

  // Count clean and solved candidates for every required rating.
  const cleanCount = new Map();
  const solvedCount = new Map();
  for (const problem of current) {
    if (!problem.rating || !required.has(problem.rating)) continue;
    const bucket = isBanned(banned, problem) ? solvedCount : cleanCount;
    bucket.set(problem.rating, (bucket.get(problem.rating) ?? 0) + 1);
  }

  // Reserve clean problems first. Only slots that clean problems cannot cover
  // are allowed to replace a solved problem.
  const keepClean = new Map();
  const keepSolved = new Map();
  const missing = [];

  for (const [rating, slots] of required) {
    const clean = Math.min(slots, cleanCount.get(rating) ?? 0);
    const solved = Math.min(slots - clean, solvedCount.get(rating) ?? 0);
    keepClean.set(rating, clean);
    keepSolved.set(rating, solved);
    for (let index = clean + solved; index < slots; index += 1) missing.push(rating);
  }

  const used = new Set(current.map(problemKey));
  const keep = [];
  const replace = [];
  const remove = [];

  for (const problem of current) {
    // An unrated contest copy can still borrow its rating from the ban hash.
    const rating = problem.rating ?? bannedRating(banned, problem) ?? null;

    if (rating === null || !required.has(rating)) {
      remove.push(problem);            // rating the settings do not ask for
    } else if (!isBanned(banned, problem) && (keepClean.get(rating) ?? 0) > 0) {
      keepClean.set(rating, keepClean.get(rating) - 1);
      keep.push(problem);
    } else if (isBanned(banned, problem) && (keepSolved.get(rating) ?? 0) > 0) {
      keepSolved.set(rating, keepSolved.get(rating) - 1);
      replace.push({ old: problem, new: takeFromPool(pool, rating, used) });
    } else {
      remove.push(problem);            // surplus slot or droppable solved copy
    }
  }

  // Every slot still empty in the multiset is filled with exactly that rating.
  const fill = fillMissing
    ? shuffle(missing).map((rating) => takeFromPool(pool, rating, used))
    : [];

  return { keep, replace, remove, fill };
}
```

Because the required set is a **multiset**, the final contest has exactly the requested ratings in any order; contest position is never used to decide what to keep.

`takeFromPool()` throws `PoolExhaustedError(rating)` when a rating has no clean problem left, so the run stops before touching Codeforces instead of adding an unfair problem.

### Complexity

| Step | Time | API calls |
|---|---|---|
| Build `banned` | O(total submissions) | **P** |
| Build `pool` | O(problemset size) | **1** |
| Check one problem | O(1) | 0 |
| Replace one problem | O(1) amortised | 0 |
| Remove one problem | O(1) | 0 |

The only real cost is the rate-limited `user.status` calls (~2 s each). Everything else is instant.

---

## Problem Identity: Exact Code First

**Problems are identified by their exact Codeforces code (`contestId + index`), with a `normalised name + rating` alias for copies.**

Codeforces reuses titles: across 11.5k problemset entries there are 436 duplicate-title groups, and 406 of them contain problems with **different ratings** (for example `Game`, `Treasure Hunt` and `Two Arrays`). A name-only hash conflates those distinct problems and can assign the wrong rating during a replacement.

The identity rule is therefore:

| Layer | Key | Used for |
|---|---|---|
| Primary | `2039C1` (exact `contestId + index`) | Matching the exact solved problem and the pool entry |
| Alias | `normalised name + rating` | Div1/Div2 and mashup copies of the same problem |
| Conservative | `normalised name` when the rating is unknown | Solved problems whose rating the API did not report |

```js
// core/keys.js
export function problemSourceCode(p) {
  return p.sourceContestId != null && p.sourceIndex != null
    ? `${p.sourceContestId}${p.sourceIndex}`
    : problemCode(p);
}

// core/banned.js
banned.aliases.set(`${problemKey(p)}\u0000${p.rating}`, true);
```

When Check reads the current problems, it resolves each one by exact source
code first and by a **unique** title second. If a title is shared by several
problemset entries (for example `Game`), it opens the problem's editor and reads
`input[name="problemQuery"]` (e.g. `2039C1 - CodeTON Round 9 ... - Shohag Loves
XOR (Easy Version)`) to recover the original code. If that fails, Check stops
before changing anything instead of guessing a rating.

The pool is de-duplicated by exact code, so genuinely different same-title
problems remain available. `used` is still name-based, so a single contest never
contains two problems with the same title.

**New problems are unrated for a while.** Codeforces assigns ratings some time
after a contest, so a fresh problem has no rating in `user.status` and is not in
the rated pool yet. If a Div1/Div2 copy is already rated, the `name + rating`
alias still bans the solved copy (for example submission `2256C` bans canonical
`2255A`). If the rating is still unknown, the conservative title fallback
applies.

**Trade-off:** an unrated solved problem cannot be mapped to one exact pool
entry, so its whole title is banned. That is rare (~1.5% of submissions) and
conservative: it may over-ban a title, but it never lets a solved problem
through.

---

## Project Structure

```
dajyu/
├── src/
│   ├── index.js                 # Entry point: startup checks + main menu loop
│   ├── config/
│   │   ├── paths.js             # ~/.dajyu paths
│   │   ├── envFile.js           # Comment-preserving .env writer
│   │   └── settings.js          # load / validate / save + .env overrides
│   ├── api/
│   │   └── codeforces.js        # Rate-limited CF API client
│   ├── browser/
│   │   ├── session.js           # Launch persistent context, login/account checks
│   │   ├── group.js             # List contests, members, add + schedule a contest
│   │   ├── contest.js           # Registrants, current problems, add/delete problems
│   │   └── mashup.js            # Open creator, create mashup, read problem list
│   ├── core/
│   │   ├── keys.js              # problemKey(), problemCode(), problemSourceCode()
│   │   ├── banned.js            # buildBanned() → exact codes + name/rating aliases
│   │   ├── pool.js              # buildPool(), filters, shuffle
│   │   ├── selector.js          # selectNew(), repair(), takeFromPool()
│   │   ├── check.js             # planCheck(), index assignment, start-time parsing
│   │   ├── participants.js      # Resolve final handle list
│   │   ├── schedule.js          # nextStartAt(), Codeforces date/time formatting
│   │   └── title.js             # Title template + date formatting
│   ├── workflows/
│   │   ├── create.js            # Create → add to group → schedule
│   │   ├── check.js             # Check → participants → ban hash → reconcile
│   │   └── settings.js          # Interactive .env editor + group/slot pickers
│   └── tui/
│       ├── theme.js             # Palette, gradient, HUD symbols, prompt theme
│       ├── prompts.js           # Inquirer wrappers with Back/Esc support
│       └── render.js            # Framed banner, HUD sections, plan box, panels
├── tests/
│   ├── settings.test.js
│   ├── env-defaults.test.js
│   ├── env-file.test.js
│   ├── group-match.test.js
│   ├── create-core.test.js
│   ├── check-core.test.js
│   ├── navigation.test.js
│   └── schedule.test.js
├── docs/
│   ├── demo/                    # Animated GIF previews + full MP4 demos
│   └── screenshots/             # Main terminal UI screenshot
├── .env.example                 # Template for all defaults
├── package.json
└── README.md
```

**Layering rule:** `core/` is pure and has no network or browser access, which makes it easy to unit-test. `api/` and `browser/` do I/O. `workflows/` connect the two, and `tui/` owns both rendering and prompt styling.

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
| `ensureGroupAccess(page, groupCode, opts)` | Confirms manager controls are present; resolves a group name to its real code and returns `{ code, name, page }` |
| `listAccountGroups(page, handle)` | Returns `{ page, handle, groups: [{ code, name }] }` for the Settings group picker, including private groups |
| `resolveGroupCode(page, name)` | Searches your profile's Groups tab (`/groups/with/<handle>`) then the public group directory for an exact name/code match |

### `browser/group.js`

| Function | Purpose |
|---|---|
| `listGroupContests(page, groupCode)` | `{ page, contests: [{ contestId, title, startTime, length, preparedBy, editHref }] }` |
| `getGroupMembers(page, groupCode)` | `{ page, handles }` from the group's Members tab |
| `addContestToGroup(page, groupCode, contestId)` | Adds a contest through the group's Add Contest form and verifies it is listed |
| `scheduleGroupContest(page, groupCode, contestId, startAt)` | Opens the group's contest edit page, sets `startDay`/`startTime` in local time, saves, and re-reads them to verify |

### `browser/contest.js`

| Function | Purpose |
|---|---|
| `readContestRegistrants(page, groupCode, contestId)` | `{ page, registrants: [{ handle, rating }] }` from `/group/<code>/contestRegistrants/<id>` |
| `readContestProblems(page, groupCode, contestId)` | `{ page, problems: [{ index, name, editHref, sourceContestId, sourceIndex }] }` |
| `readProblemSourceCode(page, editHref)` | Reads the editor's `problemQuery` and returns the original `{ code, contestId, index }`, used when a title is ambiguous |
| `addProblemsToContest(page, groupCode, contestId, problems)` | Resolves each problem to an internal id (`problemQuery`), assigns free indices and appends them (`saveMashup`) |
| `deleteContestProblems(page, groupCode, contestId, problems)` | Posts each problem's editor form with `action=delete` |

### `core/check.js`

| Function | Purpose |
|---|---|
| `planCheck({ current, banned, pool, desiredRatings, problemCount, fillMissing })` | Returns `{ keep, replace, remove, fill, expected }`; reconciles the contest to the required rating multiset, preferring clean problems over replacements |
| `assignIndices(used, count)` / `nextFreeIndex(used)` | Mirrors the mashup editor's A, B, … Z, AA index assignment |
| `parseContestStart(value)` / `hasStarted(value)` | Parses `"Nov/30/2026 23:00UTC+5.5"` in local time |

### `browser/mashup.js`

| Function | Purpose |
|---|---|
| `openMashupCreator(page)` | Gym → Mashups → "Create Mashup Contest"; throws `MashupEligibilityError` when the account is not eligible |
| `queryMashupProblems(page, problems)` | Resolves problem codes to the editor's internal ids (no save) |
| `createMashup(page, { title, durationMinutes, problems = [] })` | Creates the mashup through the page's own `/data/mashup` endpoint; `problems` may be empty, returns `{ contestId, problemsJson }` |
| `readMashupProblems(page, contestId)` | Re-reads the created contest's problem list for verification |

### `core/schedule.js`

`nextStartAt(now, '23:00')` returns the next local occurrence of the configured
start time (today if still ahead, otherwise tomorrow). `formatStartDay()` and
`formatStartTime()` produce the exact values the Codeforces edit form expects
(`Nov/30/2026` and `23:00`).

### `core/title.js`

`formatTitle(template, { n, date, group, handle })` expands `{n}`, `{date}`,
`{group}` and `{handle}`. `formatDate()` produces Codeforces-style dates such as
`11 Sept 2026`.

### `core/participants.js`

The module merges and normalises handle lists for the fairness/Check flow:

```
Check: final = creator ∪ ((groupMembers or registrants) ∪ extraHandles) − ignoreHandles
```

Create does not use this module any more, because it no longer scans solves or
adds problems. Handles are lower-cased and de-duplicated. The creator is kept
even when it appears in `ignoreHandles`, so the manager's solves are never
silently dropped. Unknown or renamed handles are reported and skipped.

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
- Runs **headed** by default and always in practice: Codeforces' bot check blocks bundled Chromium and headless mode. There is no headless setting.
- Selectors are kept in one place per module so Codeforces UI changes are easy to fix.
- Every write action (create, add to group, schedule) is followed by a **read-back verification**. If what's on Codeforces doesn't match what was intended, the tool reports the mismatch and stops.
- Write actions always show a **confirmation prompt** first.

---

## Edge Cases and Guarantees

| Situation | Behaviour |
|---|---|
| 23:00 has already passed | The start moves to the same time tomorrow. |
| Create is run before 23:00 | The start is today at the configured time. |
| Start-time save fails | The contest is already in the group; the link is still printed with a warning. |
| Codeforces reformats a saved start time | Compared semantically (`Dec/1/2026` = `Dec/01/2026`, `23:00` = `23:00:00`) and re-checked against the group listing before Dajyu warns. |
| Participant joined after the mashup was created | Included, because registrants are re-fetched on every Check. |
| Contest creator is not a registrant | Still included via `DAJYU_HANDLE`, so their solves are banned too. |
| No registrants yet | Check notes it, then fills the contest to the intended problem count; the creator's solves are still banned. |
| Participant solved a problem after the last Check | Caught on the next Check. |
| Same problem in Div1 and Div2 | Treated as one problem (same title and rating). |
| Problem solved inside an old mashup/gym | Caught by exact code, or by title when the submission has no rating. |
| Two different problems share a title | Kept distinct by exact code; a different rating is never conflated. |
| Current problem has an ambiguous title | Check reads the editor's `problemQuery` to recover the exact source code. |
| Mashup is live or finished | **Never modified.** Check refuses to run. |
| Duplicate problem across slots | Prevented with a `used` set. |
| No unsolved problem left at a rating | Clear `PoolExhaustedError` naming the rating. Nothing is changed for that mashup. |
| Handle doesn't exist / was renamed | Reported and skipped. The rest of the ban hash is still built. |
| API rate limit / 503 | Automatic backoff and retry. |
| Wrong account logged in | Startup blocks until the correct account is logged in. |
| Replacement fails mid-way on Codeforces | Read-back reports the mismatch. Re-running Check is safe (idempotent). |

**The guarantee:** at the moment a Check finishes, no problem in an upcoming mashup has an accepted submission from any current participant, as reported by the Codeforces API.

---

## Known Limitations

- **Check-to-start gap.** Someone can solve a problem after the last Check. Run Check close to start time.
- **Only accepted verdicts count.** A participant who *attempted* a problem without solving it is not banned. This could become a setting later.
- **Unrated solves.** When Codeforces reports no rating for a solved problem (~1.5% of submissions, often gyms), Dajyu cannot map it to one exact pool entry, so it bans the title conservatively. Rated problems are matched by exact code and are not affected.
- **Seen but not submitted.** The tool cannot know whether someone *read* a problem or its editorial without submitting.
- **UI changes.** Playwright selectors may need updates if Codeforces changes its pages.
- **Mashup eligibility.** Codeforces only lets accounts with enough rated participation create mashups; Dajyu can detect this, but cannot bypass it.
- **Time zone.** Start times are local to the machine running Dajyu; Codeforces converts them using the browser's timezone offset.
- **Rate limits** make very large groups (100+) slow to check, at roughly 2 s per participant.

---

## Testing

```bash
npm test
```

- `core/` modules are pure and tested without network access.
- `.env` overrides are tested against a fake environment object, and the `.env` writer is tested against a temp file (comments, quoting, appends, empty clears).
- The mashup save payload is tested with a fake page, including the empty-problem create used by Create.
- Back-navigation helpers are unit-tested (`BackError`, the shared `BACK` sentinel).
- Key test cases:
  - `problemKey` normalises whitespace, case and Unicode.
  - Bans match exact codes; same-title copies match only when their rating also matches.
  - Distinct same-title problems stay separate in the pool; the `used` set prevents duplicate titles within one contest.
  - `planCheck` keeps clean problems, replaces solved ones at the same rating, and removes unrequested ratings or surplus slots.
  - A clean duplicate is preferred over replacing a solved one.
  - Duplicate settings ratings are treated as separate slots.
  - Missing ratings are filled, or left empty when `fillMissing` is `false`.
  - `PoolExhaustedError` is thrown when a rating has no clean problem left.
  - Settings validation enforces `problemCount === ratings.length`, valid rating steps and a valid start time.
  - `.env` values override the JSON config; empty values keep defaults.
  - Group names match case-insensitively and fold punctuation.
  - `nextStartAt()` uses today before the start time and tomorrow at/after it.
  - `formatStartDay()` / `formatStartTime()` match the Codeforces edit form.
- Browser modules are tested manually against a **throwaway test group**. Don't point development runs at your real group.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "No manager access to group" | Make sure your account is a manager of the group and `DAJYU_GROUP` / `groupCode` is correct. |
| "Could not find a group named or coded …" | A group's **name** is not its URL **code**. Open the group on Codeforces and copy the code from `codeforces.com/group/<code>/…`, or set `DAJYU_GROUP` to the name shown on the group page. If the group is private, this account must be a member. |
| "This account cannot create mashups" | Codeforces only shows **Create Mashup Contest** to accounts with enough rated participation (usually three rated contests). Log in with an eligible account and set `DAJYU_HANDLE` to it. |
| "Logged in as X, expected Y" | The `.env` handle and the browser session disagree. Either change `DAJYU_HANDLE` or switch accounts in the browser, then press Enter. |
| A `.env` change is ignored | Environment values win over `~/.dajyu/config.json`. Check the variable name (`DAJYU_...`) and that `.env` is in the project root. |
| Stuck on "Performing security verification" | Complete the check in the browser window. Make sure Google Chrome is installed (Dajyu uses it instead of bundled Chromium), keep the browser headed, and avoid VPN/datacenter IPs. If it keeps looping, close Dajyu and delete `~/.dajyu/browser-profile/`, then log in again. |
| Login keeps being requested | Delete `~/.dajyu/browser-profile/` and log in again. |
| "Call limit exceeded" repeatedly | Another tool is using the API from your IP. Wait a minute and retry. |
| `PoolExhaustedError` at a rating | Loosen tag filters, lower `minContestId`, or pick a nearby rating. |
| Playwright can't find an element | Codeforces UI likely changed. Update the selector in the relevant `browser/*.js` file. |

---

## Design Principles

1. **Codeforces is the source of truth.** No database and no contest history: everything is read fresh.
2. **Deterministic, rule-based core.** Selection and validation are plain code.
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