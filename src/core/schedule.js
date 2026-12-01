const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const START_TIME_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/**
 * Parse an `HH:MM` start time (24-hour clock).
 * Throws a readable error so a bad `.env` value fails at startup.
 */
export function parseStartTime(value = '23:00') {
  const match = String(value).trim().match(START_TIME_PATTERN);
  if (!match) {
    throw new Error(`Invalid start time "${value}". Use HH:MM in 24-hour time, e.g. 23:00.`);
  }
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

/**
 * The next occurrence of `startTime` in local time.
 *
 * If that time has already passed today, the result is tomorrow. Used to
 * schedule a mashup at 23:00 today, or 23:00 tomorrow when it is already 23:00
 * or later.
 */
export function nextStartAt(now = new Date(), startTime = '23:00') {
  const { hour, minute } = parseStartTime(startTime);
  const at = new Date(now);
  at.setHours(hour, minute, 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  return at;
}

/** Codeforces date-picker format, e.g. "Nov/30/2026". */
export function formatStartDay(date) {
  return `${MONTHS[date.getMonth()]}/${date.getDate()}/${date.getFullYear()}`;
}

function parseStartDay(value) {
  const match = String(value ?? '')
    .trim()
    .match(/^([A-Za-z]{3})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const month = MONTHS.findIndex((name) => name.toLowerCase() === match[1].toLowerCase());
  if (month < 0) return null;
  return { month, day: Number(match[2]), year: Number(match[3]) };
}

function parseClock(value) {
  const match = String(value ?? '')
    .trim()
    .match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
}

/**
 * Compare a start read back from Codeforces with the requested one.
 *
 * Codeforces may re-render `Dec/1/2026` as `Dec/01/2026` and `23:00` as
 * `23:00:00`, so compare the values, not the raw strings.
 */
export function startsMatch(savedDay, savedTime, wantedDay, wantedTime) {
  const saved = parseStartDay(savedDay);
  const wanted = parseStartDay(wantedDay);
  if (!saved || !wanted) return false;
  if (saved.month !== wanted.month || saved.day !== wanted.day || saved.year !== wanted.year) {
    return false;
  }
  return parseClock(savedTime) === parseClock(wantedTime);
}

/** 24-hour clock, e.g. "23:00". */
export function formatStartTime(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
