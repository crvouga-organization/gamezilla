import type { ScenarioOutcome } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import type { Scenario } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import { scenarioId } from '@pkgs/deterministic-scenario-shared-ts/scenario';

export const EXPLORATION_CORPUS_VERSION = 1;

export type ExplorationCorpusEntry = {
  readonly id: string;
  readonly scenario: Scenario;
  readonly features: readonly string[];
};

export type ExplorationCorpus = {
  readonly version: typeof EXPLORATION_CORPUS_VERSION;
  readonly entries: readonly ExplorationCorpusEntry[];
};

export const EMPTY_EXPLORATION_CORPUS: ExplorationCorpus = {
  version: EXPLORATION_CORPUS_VERSION,
  entries: [],
};

export function explorationCorpusEntry(
  outcome: ScenarioOutcome
): ExplorationCorpusEntry {
  return {
    id: scenarioId(outcome.scenario),
    scenario: outcome.scenario,
    features: [...outcome.features].sort(),
  };
}

function cost({ scenario }: ExplorationCorpusEntry): number {
  return scenario.steps.length;
}

function mostUseful(
  entries: readonly ExplorationCorpusEntry[],
  covered: ReadonlySet<string>
): ExplorationCorpusEntry | null {
  let best: ExplorationCorpusEntry | null = null;
  let bestGain = 0;
  for (const entry of entries) {
    const gain = entry.features.filter((name) => !covered.has(name)).length;
    if (
      gain > bestGain ||
      (gain === bestGain &&
        gain > 0 &&
        best !== null &&
        cost(entry) < cost(best))
    ) {
      best = entry;
      bestGain = gain;
    }
  }
  return best;
}

export function compactExplorationCorpus(
  entries: readonly ExplorationCorpusEntry[],
  maxPerTarget: number
): ExplorationCorpus {
  const byTarget = Map.groupBy(entries, ({ scenario }) => scenario.target);
  const kept: ExplorationCorpusEntry[] = [];
  for (const candidates of byTarget.values()) {
    const covered = new Set<string>();
    for (let picked = 0; picked < maxPerTarget; picked++) {
      const next = mostUseful(candidates, covered);
      if (next === null) break;
      kept.push(next);
      for (const feature of next.features) covered.add(feature);
    }
  }
  return {
    version: EXPLORATION_CORPUS_VERSION,
    entries: kept.sort((left, right) => (left.id < right.id ? -1 : 1)),
  };
}
