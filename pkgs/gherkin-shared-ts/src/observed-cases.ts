const observations = new WeakMap<object, Set<string>>();

export function observeCase(world: object, id: string): void {
  const cases = observations.get(world) ?? new Set<string>();
  cases.add(id);
  observations.set(world, cases);
}

export function takeObservedCases(world: unknown): string[] {
  if (typeof world !== 'object' || world === null) return [];
  const cases = observations.get(world);
  observations.delete(world);
  return [...(cases ?? [])];
}
