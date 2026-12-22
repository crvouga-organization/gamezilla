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

const FIXED_COST = 2_000;
const KEPT_PER_TARGET = 30;
const COMPACTED_ABOVE = 60;

type WeighedEntry = {
  readonly entry: ExplorationCorpusEntry;
  readonly cost: number;
};

function weighed(entry: ExplorationCorpusEntry): WeighedEntry {
  return { entry, cost: JSON.stringify(entry.scenario).length + FIXED_COST };
}

function mostUseful(
  candidates: readonly WeighedEntry[],
  covered: ReadonlySet<string>
): ExplorationCorpusEntry | null {
  let best: WeighedEntry | null = null;
  let bestGain = 0;
  for (const candidate of candidates) {
    const gain = candidate.entry.features.filter(
      (name) => !covered.has(name)
    ).length;
    if (gain === 0) continue;
    if (best !== null && gain * best.cost <= bestGain * candidate.cost)
      continue;
    best = candidate;
    bestGain = gain;
  }
  return best?.entry ?? null;
}

export function compactExplorationCorpus(
  entries: readonly ExplorationCorpusEntry[],
  maxPerTarget: number
): ExplorationCorpus {
  const byTarget = Map.groupBy(entries, ({ scenario }) => scenario.target);
  const kept: ExplorationCorpusEntry[] = [];
  for (const ofTarget of byTarget.values()) {
    const candidates = ofTarget.map(weighed);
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

export function growExplorationCorpus(
  corpus: ExplorationCorpusEntry[],
  target: string,
  added: readonly ExplorationCorpusEntry[]
): void {
  corpus.push(...added);
  const own = corpus.filter(({ scenario }) => scenario.target === target);
  if (own.length <= COMPACTED_ABOVE) return;
  const others = corpus.filter(({ scenario }) => scenario.target !== target);
  const { entries } = compactExplorationCorpus(own, KEPT_PER_TARGET);
  corpus.splice(0, corpus.length, ...others, ...entries);
}
