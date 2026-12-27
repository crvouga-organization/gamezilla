import {
  type FaultCounts,
  faultCounts,
} from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { ExplorationBatchReport } from './exploration-batch';
import type { ExplorationCorpusEntry } from './exploration-corpus';
import type { ExploratoryFinding } from './exploratory-finding';
import type { ExplorationStrategy } from './strategies';
import { EXPLORATION_STRATEGIES } from './strategies';

export type TargetTally = {
  batches: number;
  scenarios: number;
  shrinkScenarios: number;
  applied: number;
  sweptSteps: number;
  skipped: number;
  idle: number;
  virtualMs: number;
  elapsedMs: number;
  searchMs: number;
  readonly faultSearch: FaultCounts;
  schedules: number;
  independentSchedules: number;
  determinismAudits: number;
  novelty: number;
  readonly features: Map<string, number>;
  readonly everSeen: Map<string, number>;
  readonly checks: Record<string, number>;
  readonly strategies: Record<string, number>;
  readonly strategyNovelty: Map<ExplorationStrategy, number>;
  readonly avoided: Set<string>;
};

export type StoredCoverage = ReadonlyMap<string, ReadonlyMap<string, number>>;

export type ExploratoryCampaignState = {
  readonly tallies: Map<string, TargetTally>;
  readonly coverage: StoredCoverage;
  readonly corpus: ExplorationCorpusEntry[];
  readonly findings: ExploratoryFinding[];
  readonly known: Set<string>;
  readonly recurrences: Record<string, number>;
  batches: number;
};

const NOVELTY_MEMORY = 0.7;
const FIRST_NOVELTY = 20;

export function createExploratoryCampaignState(start: {
  readonly known: ReadonlySet<string>;
  readonly corpus: readonly ExplorationCorpusEntry[];
  readonly coverage: StoredCoverage;
}): ExploratoryCampaignState {
  return {
    tallies: new Map(),
    coverage: start.coverage,
    corpus: [...start.corpus],
    findings: [],
    known: new Set(start.known),
    recurrences: {},
    batches: 0,
  };
}

export function tallyOf(
  state: ExploratoryCampaignState,
  target: ScenarioTarget
): TargetTally {
  const existing = state.tallies.get(target.id);
  if (existing !== undefined) return existing;
  const tally: TargetTally = {
    batches: 0,
    scenarios: 0,
    shrinkScenarios: 0,
    applied: 0,
    sweptSteps: 0,
    skipped: 0,
    idle: 0,
    virtualMs: 0,
    elapsedMs: 0,
    searchMs: 0,
    faultSearch: faultCounts(),
    schedules: 0,
    independentSchedules: 0,
    determinismAudits: 0,
    novelty: FIRST_NOVELTY,
    features: new Map(),
    everSeen: new Map(state.coverage.get(target.id)),
    checks: {},
    strategies: {},
    strategyNovelty: new Map(),
    avoided: new Set(),
  };
  state.tallies.set(target.id, tally);
  return tally;
}

function remember(previous: number, latest: number): number {
  return previous * NOVELTY_MEMORY + latest * (1 - NOVELTY_MEMORY);
}

export function absorb(
  tally: TargetTally,
  report: ExplorationBatchReport
): number {
  tally.batches += 1;
  tally.scenarios += report.scenarios;
  tally.shrinkScenarios += report.shrinkScenarios;
  tally.applied += report.commands.applied;
  tally.skipped += report.commands.skipped;
  tally.idle += report.commands.idle;
  tally.virtualMs += report.virtualMs;
  tally.elapsedMs += report.elapsedMs;
  let novel = 0;
  for (const [feature, count] of report.features) {
    if (!tally.everSeen.has(feature)) novel += 1;
    tally.everSeen.set(feature, (tally.everSeen.get(feature) ?? 0) + count);
    tally.features.set(feature, (tally.features.get(feature) ?? 0) + count);
  }
  for (const [id, count] of Object.entries(report.checks))
    tally.checks[id] = (tally.checks[id] ?? 0) + count;
  const { strategy } = report.plan;
  tally.strategies[strategy] =
    (tally.strategies[strategy] ?? 0) + report.scenarios;
  tally.novelty = remember(tally.novelty, novel);
  tally.strategyNovelty.set(
    strategy,
    remember(tally.strategyNovelty.get(strategy) ?? FIRST_NOVELTY, novel)
  );
  return novel;
}

function weighted<T>(
  items: readonly T[],
  weightOf: (item: T) => number,
  rng: Rng
): T | null {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0);
  let remaining = rng.next() * total;
  for (const item of items) {
    remaining -= weightOf(item);
    if (remaining < 0) return item;
  }
  return items.at(-1) ?? null;
}

export function chooseTarget(
  state: ExploratoryCampaignState,
  targets: readonly ScenarioTarget[],
  emphasis: ReadonlyMap<string, number>,
  rng: Rng
): ScenarioTarget | null {
  const untouched = targets.find(
    (target) => (state.tallies.get(target.id)?.batches ?? 0) === 0
  );
  if (untouched !== undefined) return untouched;
  return weighted(
    targets,
    (target) =>
      (emphasis.get(target.id) ?? 1) *
      (1 + Math.sqrt(tallyOf(state, target).novelty)),
    rng
  );
}

function suits(
  target: ScenarioTarget,
  name: ExplorationStrategy,
  hasCorpus: boolean
): boolean {
  if (target.actions.length === 0) return name === 'broad';
  if (name === 'mutation') return hasCorpus;
  if (name === 'faults')
    return (
      target.actions.some(({ fault }) => fault !== null) ||
      Object.values(target.networks).some((profiles) => profiles.length > 0)
    );
  return true;
}

export function chooseStrategy(args: {
  readonly target: ScenarioTarget;
  readonly tally: TargetTally;
  readonly allowed: readonly ExplorationStrategy[];
  readonly hasCorpus: boolean;
  readonly hasRegressions: boolean;
  readonly rng: Rng;
}): ExplorationStrategy {
  const { target, tally, allowed } = args;
  const usable = EXPLORATION_STRATEGIES.filter(
    (name) =>
      allowed.includes(name) &&
      suits(target, name, args.hasCorpus || args.hasRegressions)
  );
  if (usable.includes('faults')) {
    if (tally.batches === 0) return 'faults';
    if (tally.batches === 1 && usable.includes('systematic'))
      return 'systematic';
  }
  if (
    args.hasRegressions &&
    usable.includes('mutation') &&
    !tally.strategies['mutation']
  )
    return 'mutation';
  return (
    weighted(
      usable,
      (name) => 1 + Math.sqrt(tally.strategyNovelty.get(name) ?? FIRST_NOVELTY),
      args.rng
    ) ?? 'broad'
  );
}
