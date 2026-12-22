import { expect, test } from 'bun:test';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { ExplorationBounds } from './bounded-exploration';
import { exploreWithinBounds } from './bounded-exploration';

export function exploratorySuite(
  targets: readonly ScenarioTarget[],
  bounds: ExplorationBounds
): void {
  test.each(targets.map((target) => [target.id, target] as const))(
    'a bounded exploration of %s breaks no contract',
    async (_id, target) => {
      const { problems } = await exploreWithinBounds(target, bounds);
      expect(problems).toEqual([]);
    }
  );
}
