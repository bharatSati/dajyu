function normalize(handle) {
  return String(handle ?? '')
    .trim()
    .replace(/^@/, '');
}

/**
 * final = (groupMembers ∪ extraHandles) − ignoreHandles
 *
 * Handles are compared case-insensitively and de-duplicated. The first spelling
 * seen wins, so the handle keeps Codeforces' own casing.
 */
export function mergeParticipants({ groupMembers = [], extraHandles = [], ignoreHandles = [] }) {
  const ignored = new Set(
    ignoreHandles.map((handle) => normalize(handle).toLowerCase()).filter(Boolean),
  );
  const seen = new Set();
  const result = [];

  for (const raw of [...groupMembers, ...extraHandles]) {
    const handle = normalize(raw);
    const key = handle.toLowerCase();
    if (!key || ignored.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(handle);
  }

  return result;
}
