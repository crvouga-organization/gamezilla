export type CoveredTarget = {
  readonly id: string;
  readonly sources: readonly string[];
};

const CHANGED_WEIGHT = 3;

export function emphasisFor(
  targets: readonly CoveredTarget[],
  changedPaths: readonly string[]
): Readonly<Record<string, number>> {
  const packages = new Set(
    changedPaths.map((path) => path.split('/').slice(0, 2).join('/'))
  );
  return Object.fromEntries(
    targets
      .filter(({ sources }) => sources.some((source) => packages.has(source)))
      .map(({ id }) => [id, CHANGED_WEIGHT])
  );
}
