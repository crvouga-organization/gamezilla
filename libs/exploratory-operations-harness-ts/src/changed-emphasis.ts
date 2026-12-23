import { coveringTargets } from '@libs/exploratory-testing-harness-ts/catalog-targets';

export type CoveredTarget = {
  readonly id: string;
  readonly sources: readonly string[];
};

const CHANGED_WEIGHT = 3;

export function emphasisFor(
  targets: readonly CoveredTarget[],
  changedPaths: readonly string[]
): Readonly<Record<string, number>> {
  return Object.fromEntries(
    coveringTargets(targets, changedPaths).map(({ id }) => [id, CHANGED_WEIGHT])
  );
}
