import { missingAt } from '@platform/deterministic-scenario-shared/fidelity-gaps';
import type {
  Scenario,
  ScenarioStep,
} from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { ExplorationCorpusEntry } from '@platform/exploratory-testing-shared/exploration-corpus';

function runs(target: ScenarioTarget, step: ScenarioStep): boolean {
  try {
    return target.accepts(step);
  } catch {
    return false;
  }
}

function compatibleWith(targets: readonly ScenarioTarget[]) {
  const known = new Map(targets.map((target) => [target.id, target]));
  return (scenario: Scenario) => {
    const target = known.get(scenario.target);
    return (
      target !== undefined &&
      scenario.fidelity === 'in-process' &&
      scenario.steps.every((step) => runs(target, step)) &&
      missingAt(target, scenario, 'in-process').length === 0
    );
  };
}

export function usableCorpus(
  entries: readonly ExplorationCorpusEntry[],
  targets: readonly ScenarioTarget[]
): readonly ExplorationCorpusEntry[] {
  const compatible = compatibleWith(targets);
  return entries.filter(({ scenario }) => compatible(scenario));
}

export function usableRegressions(
  scenarios: readonly Scenario[],
  targets: readonly ScenarioTarget[]
): ReadonlyMap<string, readonly Scenario[]> {
  const compatible = compatibleWith(targets);
  return Map.groupBy(
    scenarios.filter((s) => s.steps.length > 0 && compatible(s)),
    (s) => s.target
  );
}
