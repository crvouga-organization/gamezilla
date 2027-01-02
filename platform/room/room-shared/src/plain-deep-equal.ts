const MAX_EQUALITY_STEPS = 2 ** 26;

type PendingPair = readonly [unknown, unknown];

export function plainDeepEqual(a: unknown, b: unknown): boolean {
  const pending: PendingPair[] = [[a, b]];
  for (let step = 0; step < MAX_EQUALITY_STEPS; step++) {
    const pair = pending.pop();
    if (pair === undefined) return true;
    if (!comparePair(pair[0], pair[1], pending)) return false;
  }
  throw new RangeError(
    `deep equality needs more than ${MAX_EQUALITY_STEPS} steps`
  );
}

function comparePair(a: unknown, b: unknown, pending: PendingPair[]): boolean {
  if (a === b) return true;
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  ) {
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b))
    return queueArrayPairs(a, b, pending);
  if (Array.isArray(a) || Array.isArray(b)) return false;
  return queueRecordPairs(a, b, pending);
}

function queueArrayPairs(
  a: readonly unknown[],
  b: readonly unknown[],
  pending: PendingPair[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) pending.push([a[i], b[i]]);
  return true;
}

function queueRecordPairs(
  a: object,
  b: object,
  pending: PendingPair[]
): boolean {
  // A key explicitly set to undefined is the same as an absent key: JSON
  // serialization (room state re-reads, event transport) drops it, so
  // in-memory and re-read copies of the same plain data must compare equal.
  const definedKeys = (value: object) =>
    Object.keys(value).filter((key) => Reflect.get(value, key) !== undefined);
  const keys = definedKeys(a);
  if (keys.length !== definedKeys(b).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(b, key) || Reflect.get(b, key) === undefined)
      return false;
    pending.push([Reflect.get(a, key), Reflect.get(b, key)]);
  }
  return true;
}
