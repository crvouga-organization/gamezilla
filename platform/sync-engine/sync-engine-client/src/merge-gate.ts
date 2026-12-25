type MergeGate = { chain: Promise<void> };
const mergeGates = new WeakMap<object, MergeGate>();

export function mergeGateFor(db: object): MergeGate {
  const existing = mergeGates.get(db);
  if (existing !== undefined) return existing;
  const created: MergeGate = { chain: Promise.resolve() };
  mergeGates.set(db, created);
  return created;
}
