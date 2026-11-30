/** Format like Codeforces contest names, e.g. "11 Sept 2026". */
export function formatDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
    .format(date)
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Expand a title template.
 *
 * Supported placeholders: {n}, {date}, {group}, {handle}.
 * Unknown placeholders are left untouched so typos stay visible.
 */
export function formatTitle(template, { n = 1, date = new Date(), group = '', handle = '' } = {}) {
  return String(template ?? '')
    .replace(/\{n\}/g, String(n))
    .replace(/\{date\}/g, formatDate(date))
    .replace(/\{group\}/g, String(group))
    .replace(/\{handle\}/g, String(handle))
    .trim();
}
