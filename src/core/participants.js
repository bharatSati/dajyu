function normalize(handle) {
  return String(handle ?? '')
    .trim()
    .replace(/^@/, '');
}

/**
 * final = creatorHandle ∪ ((groupMembers ∪ extraHandles) − ignoreHandles)
 *
 * Handles are compared case-insensitively and de-duplicated. The first spelling
 * seen wins, so the handle keeps Codeforces' own casing.
 *
 * The creator is always kept, even when the creator is not registered for the
 * contest (managers usually are not) or appears in `ignoreHandles`. Its solves
 * must always be part of the ban hash.
 */
export function mergeParticipants({
  creatorHandle = '',
  groupMembers = [],
  extraHandles = [],
  ignoreHandles = [],
}) {
  const ignored = new Set(
    ignoreHandles.map((handle) => normalize(handle).toLowerCase()).filter(Boolean),
  );
  const seen = new Set();
  const result = [];

  const creator = normalize(creatorHandle);
  if (creator) {
    seen.add(creator.toLowerCase());
    result.push(creator);
  }

  for (const raw of [...groupMembers, ...extraHandles]) {
    const handle = normalize(raw);
    const key = handle.toLowerCase();
    if (!key || ignored.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(handle);
  }

  return result;
}
