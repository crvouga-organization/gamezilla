import type { ScenarioStep } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import {
  branchesOf,
  ELAPSE,
  TOGETHER,
} from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type { ExplorationCorpusEntry } from '@pkgs/exploratory-testing-shared-ts/exploration-corpus';

function runs(
  target: ScenarioTarget,
  names: ReadonlySet<string>,
  step: ScenarioStep
): boolean {
  try {
    if (step.action === ELAPSE) return target.elapse !== null;
    const branches = step.action === TOGETHER ? branchesOf(step.args) : [step];
    return (
      branches.every(({ action }) => names.has(action)) && target.accepts(step)
    );
  } catch {
    return false;
  }
}

export function usableCorpus(
  entries: readonly ExplorationCorpusEntry[],
  targets: readonly ScenarioTarget[]
): readonly ExplorationCorpusEntry[] {
  const known = new Map(
    targets.map((target) => [
      target.id,
      { target, names: new Set(target.actions.map(({ name }) => name)) },
    ])
  );
  return entries.filter(({ scenario }) => {
    const found = known.get(scenario.target);
    return (
      found !== undefined &&
      scenario.steps.every((step) => runs(found.target, found.names, step))
    );
  });
}
