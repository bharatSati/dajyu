/**
 * A problem's identity is its normalised name, not only contestId + index.
 * Div1/Div2 copies and mashup copies keep the same name, so they collapse to
 * one key and a solve of any copy bans all of them.
 */
export function problemKey(problem) {
  return String(problem?.name ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Codeforces problem code, e.g. 2039C1. */
export function problemCode(problem) {
  if (problem?.contestId === undefined || problem?.index === undefined) return '';
  return `${problem.contestId}${problem.index}`;
}
