const CLOCK_TOLERANCE_MS = 5 * 60_000;

export function searchIntentId(atMs: number, nonce: string) {
  return `${Math.trunc(atMs)}:${nonce}`;
}

export function recentSearchIntent(id: string, nowMs: number) {
  const split = id.indexOf(':');
  if (split < 1 || split >= id.length - 1) return false;
  const stamp = id.slice(0, split);
  const atMs = Number(stamp);
  return (
    Number.isSafeInteger(atMs) &&
    String(atMs) === stamp &&
    Math.abs(nowMs - atMs) <= CLOCK_TOLERANCE_MS
  );
}
