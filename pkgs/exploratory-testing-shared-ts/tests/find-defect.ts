import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { exploreWithinBounds } from '@pkgs/exploratory-testing-shared-ts/bounded-exploration';
import type { ExploratoryFinding } from '@pkgs/exploratory-testing-shared-ts/exploratory-finding';

const SEEDS = ['first', 'second', 'third', 'fourth', 'fifth'] as const;

export const BOUNDS = { batches: 14, scenariosPerBatch: 40 } as const;

export type Detection = {
  readonly finding: ExploratoryFinding;
  readonly scenarios: number;
};

export async function findDefect(
  target: ScenarioTarget,
  invariant: string
): Promise<Detection> {
  let scenarios = 0;
  for (const seed of SEEDS) {
    const { findings, tally } = await exploreWithinBounds(target, {
      ...BOUNDS,
      seed,
    });
    scenarios += tally.scenarios;
    const finding = findings.find(
      ({ failure }) => (failure.invariant ?? failure.kind) === invariant
    );
    if (finding !== undefined) return { finding, scenarios };
  }
  throw new Error(
    `${target.id}: ${invariant} was not found in ${String(scenarios)} scenarios`
  );
}
