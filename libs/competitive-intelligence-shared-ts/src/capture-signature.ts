const MAX_LANDMARKS = 60;
const ADVERT = /^(?:close shopping anchor|these are topics related to)/i;

function normalizeLandmark(raw: string): string {
  return raw
    .replaceAll(/\s+/g, ' ')
    .replaceAll(/[\d.,:]*\d[\d.,:]*/g, '#')
    .trim()
    .slice(0, 80);
}

export function normalizeLandmarks(
  raw: readonly string[],
  volatile: readonly string[] = []
): string[] {
  const changing = volatile.map((pattern) => new RegExp(pattern));
  const clean = raw
    .map(normalizeLandmark)
    .filter((value) => /[a-z]{2}/i.test(value) && !value.includes('@'))
    .filter((value) => !ADVERT.test(value))
    .filter((value) => !changing.some((pattern) => pattern.test(value)));
  return [...new Set(clean)].sort().slice(0, MAX_LANDMARKS);
}

export function landmarkOverlap(
  before: readonly string[],
  after: readonly string[]
): number {
  const union = new Set([...before, ...after]);
  if (union.size === 0) return 1;
  const later = new Set(after);
  return before.filter((entry) => later.has(entry)).length / union.size;
}

export function hashDistance(a: string, b: string): number {
  const difference = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  return difference.toString(2).replaceAll('0', '').length;
}

export function isBlank(capture: {
  readonly landmarks: readonly string[];
  readonly dhash: string;
}): boolean {
  return capture.landmarks.length === 0 && /^0+$/.test(capture.dhash);
}
