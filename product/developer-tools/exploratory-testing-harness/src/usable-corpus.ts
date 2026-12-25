import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { ExplorationCorpusEntry } from '@platform/exploratory-testing-shared/exploration-corpus';

function runs(target: ScenarioTarget, step: ScenarioStep): boolean {
  try {
    return target.accepts(step);
  } catch {
    return false;
  }
}

export function usableCorpus(
  entries: readonly ExplorationCorpusEntry[],
  targets: readonly ScenarioTarget[]
): readonly ExplorationCorpusEntry[] {
  const known = new Map(targets.map((target) => [target.id, target]));
  return entries.filter(({ scenario }) => {
    const target = known.get(scenario.target);
    return (
      target !== undefined && scenario.steps.every((step) => runs(target, step))
    );
  });
}
