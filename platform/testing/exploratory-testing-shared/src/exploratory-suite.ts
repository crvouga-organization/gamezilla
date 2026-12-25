import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { ExplorationBounds } from './bounded-exploration';
import { exploreWithinBounds } from './bounded-exploration';
import type { DefectSearch } from './find-defect';
import { DEFECT_SEARCH, findDefect } from './find-defect';

export type KnownDefect = {
  readonly name: string;
  readonly breaks: string;
  readonly faulty: ScenarioTarget;
  readonly correct: ScenarioTarget;
};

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

export function knownDefectSuite(
  defects: readonly KnownDefect[],
  search: DefectSearch = DEFECT_SEARCH
): void {
  test.each(defects.map((known) => [known.name, known.breaks, known] as const))(
    'exploration finds that %s breaks %s, and the correct system passes',
    async (_name, breaks, { faulty, correct }) => {
      const {
        finding: { classification, minimized },
      } = await findDefect(faulty, breaks, search);
      expect(classification.reproduction).toBe('confirmed');
      const repaired = await replayScenario(
        correct,
        { ...minimized.scenario, target: correct.id },
        null
      );
      expect(repaired.failure).toBeNull();
    }
  );
}
