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

/**
 * The original Codeforces problem code.
 *
 * A group mashup row only links to the group copy, so `contestId`/`index` are
 * the mashup's own coordinates. When the row has been resolved back to the
 * original problem, `sourceContestId`/`sourceIndex` identify the real problem.
 */
export function problemSourceCode(problem) {
  const hasSource =
    problem?.sourceContestId !== undefined &&
    problem?.sourceContestId !== null &&
    problem?.sourceIndex !== undefined &&
    problem?.sourceIndex !== null;

  return hasSource ? `${problem.sourceContestId}${problem.sourceIndex}` : problemCode(problem);
}
