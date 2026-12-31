import { present } from '@platform/assert-shared/present';
import {
  exploreFaults,
  type FaultReport,
  type FaultSearch,
} from '@platform/deterministic-scenario-shared/fault-exploration';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { createRng } from '@platform/test-runtime-shared/rng';
import type {
  ExplorationBatchReport,
  ObservedFailure,
  PlayAhead,
} from './exploration-batch';
import { exploreBatch } from './exploration-batch';
import type { ExplorationCorpusEntry } from './exploration-corpus';
import {
  explorationCorpusEntry,
  growExplorationCorpus,
} from './exploration-corpus';
import type {
  ExploratoryCampaignState,
  StoredCoverage,
  TargetTally,
} from './exploratory-campaign-state';
import {
  absorb,
  chooseStrategy,
  chooseTarget,
  createExploratoryCampaignState,
  tallyOf,
} from './exploratory-campaign-state';
import type { ExploratoryFinding } from './exploratory-finding';
import type { InvestigationBudget } from './investigate';
import { auditDeterminism, investigate, timeIsUp } from './investigate';
import { exploreDeadlines, exploreSchedules } from './schedule-exploration';
import { keepingSteps } from './step-removal';
import type { ExplorationPlan, ExplorationStrategy } from './strategies';
import { planExploration, type SearchBase, targetOffers } from './strategies';

export type PlannedBatch = {
  readonly target: string;
  readonly plan: ExplorationPlan;
  readonly seed: number;
  readonly runs: number;
};

export type ExploratoryCampaignEvent =
  | { readonly type: 'started'; readonly batch: PlannedBatch }
  | {
      readonly type: 'batch';
      readonly report: ExplorationBatchReport;
      readonly novel: number;
    }
  | { readonly type: 'finding'; readonly finding: ExploratoryFinding };

export type ExploratoryCampaignRequest = {
  readonly targets: readonly ScenarioTarget[];
  readonly emphasis: ReadonlyMap<string, number>;
  readonly strategies: readonly ExplorationStrategy[];
  readonly seed: string;
  readonly deadlineMs: number;
  readonly batchMs: number;
  readonly maxRuns: number;
  readonly maxBatches: number;
  readonly goesOn?: (state: ExploratoryCampaignState) => boolean;
  readonly maxShrinks: number;
  readonly auditShare: number;
  readonly schedulesPerBase: number;
  readonly faultProbeSteps?: number | undefined;
  readonly corpus: readonly ExplorationCorpusEntry[];
  readonly regressions?: ReadonlyMap<string, readonly Scenario[]>;
  readonly coverage: StoredCoverage;
  readonly known: ReadonlySet<string>;
  readonly budget: InvestigationBudget;
  readonly playAhead?: PlayAhead | undefined;
  readonly observe: (
    event: ExploratoryCampaignEvent,
    state: ExploratoryCampaignState
  ) => void;
};

const MIN_RUNS = 4;
const FIRST_RUNS = 8;
const SEED_LIMIT = 0x7fffffff;
const AVOID_SHARE = 0.5;
const SCHEDULE_BASES = 3;
const CORPUS_PER_BATCH = 12;

function runsFor(
  tally: TargetTally,
  request: ExploratoryCampaignRequest
): number {
  if (request.batchMs === Number.POSITIVE_INFINITY) return request.maxRuns;
  const executed = tally.scenarios + tally.shrinkScenarios;
  if (executed === 0 || tally.elapsedMs <= 0)
    return Math.min(FIRST_RUNS, request.maxRuns);
  const perMs = executed / tally.elapsedMs;
  return Math.max(
    MIN_RUNS,
    Math.min(request.maxRuns, Math.round(request.batchMs * perMs))
  );
}

function avoiding(
  plan: ExplorationPlan,
  tally: TargetTally,
  rng: Rng
): ExplorationPlan {
  if (tally.avoided.size === 0 || rng.next() >= AVOID_SHARE) return plan;
  const weights: Record<string, number> = { ...plan.weights };
  for (const action of tally.avoided) weights[action] = 0;
  return Object.values(weights).some((weight) => weight > 0)
    ? { ...plan, weights }
    : plan;
}

function planBatch(
  request: ExploratoryCampaignRequest,
  state: ExploratoryCampaignState,
  target: ScenarioTarget,
  rng: Rng
): ExplorationPlan {
  const tally = tallyOf(state, target);
  const corpus = state.corpus.flatMap(({ scenario }) =>
    scenario.target === target.id ? [scenario] : []
  );
  const regressions = request.regressions?.get(target.id) ?? [];
  const strategy = chooseStrategy({
    target,
    tally,
    allowed: request.strategies,
    hasCorpus: corpus.length > 0,
    hasRegressions: regressions.length > 0,
    rng: rng.fork('strategy'),
  });
  const regression =
    strategy === 'mutation' &&
    regressions.length > 0 &&
    (!tally.strategies['mutation'] ||
      !corpus.length ||
      rng.fork('regression').next() < 0.5);
  const plan = planExploration(strategy, {
    target,
    corpus: regression ? regressions : corpus,
    rng: rng.fork('plan'),
    seen: tally.everSeen,
  });
  return avoiding(
    regression ? { ...plan, regression } : plan,
    tally,
    rng.fork('avoid')
  );
}

async function record(
  request: ExploratoryCampaignRequest,
  state: ExploratoryCampaignState,
  target: ScenarioTarget,
  found: {
    readonly plan: ExplorationPlan;
    readonly seed: number;
    readonly observed: ObservedFailure;
  }
): Promise<void> {
  const { observed } = found;
  if (state.known.has(observed.fingerprint)) return;
  state.known.add(observed.fingerprint);
  const finding = await investigate({
    target,
    original: observed.original,
    smallest: observed.smallest,
    discovery: {
      strategy: found.plan.strategy,
      seed: found.seed,
      replayPath: observed.replayPath,
      shrinks: observed.shrinks,
    },
    budget: request.budget,
  });
  state.known.add(finding.failure.fingerprint);
  state.findings.push(finding);
  const last = finding.minimized.scenario.steps.at(-1)?.action;
  if (last !== undefined) tallyOf(state, target).avoided.add(last);
  request.observe({ type: 'finding', finding }, state);
}

function worthRepeating({
  novel,
  latest,
}: ExplorationBatchReport): readonly ScenarioOutcome[] {
  return latest === null || novel.includes(latest) ? novel : [...novel, latest];
}

async function auditSome(
  request: ExploratoryCampaignRequest,
  state: ExploratoryCampaignState,
  target: ScenarioTarget,
  batch: { readonly report: ExplorationBatchReport; readonly rng: Rng }
): Promise<void> {
  const { report, rng } = batch;
  for (const outcome of worthRepeating(report)) {
    if (rng.next() >= request.auditShare) continue;
    if (timeIsUp(request.budget, request.deadlineMs)) return;
    tallyOf(state, target).determinismAudits += 1;
    const finding = await auditDeterminism({
      target,
      outcome,
      discovery: {
        strategy: report.plan.strategy,
        seed: report.seed,
        replayPath: null,
        shrinks: 0,
      },
      budget: request.budget,
    });
    if (finding === null || state.known.has(finding.failure.fingerprint))
      continue;
    state.known.add(finding.failure.fingerprint);
    state.findings.push(finding);
    request.observe({ type: 'finding', finding }, state);
  }
}

function rememberReplay(
  state: ExploratoryCampaignState,
  tally: TargetTally,
  outcome: ScenarioOutcome,
  kind: 'fault' | 'schedule'
): void {
  if (kind === 'fault') tally.sweptSteps += outcome.commands.applied;
  const novel = outcome.features.some((name) => !tally.everSeen.has(name));
  for (const feature of outcome.features) {
    tally.features.set(feature, (tally.features.get(feature) ?? 0) + 1);
    tally.everSeen.set(feature, (tally.everSeen.get(feature) ?? 0) + 1);
  }
  for (const [id, count] of Object.entries(outcome.checks))
    tally.checks[id] = (tally.checks[id] ?? 0) + count;
  if (novel && outcome.failure === null)
    growExplorationCorpus(state.corpus, outcome.scenario.target, [
      explorationCorpusEntry(outcome),
    ]);
}

function countFaults(tally: TargetTally, report: FaultReport) {
  for (const key of [
    'candidates',
    'explored',
    'skipped',
    'fired',
    'recovered',
    'unconfirmed',
  ] as const)
    tally.faultSearch[key] += report[key];
  const note = (feature: string, count: number) => {
    if (count > 0)
      tally.features.set(feature, (tally.features.get(feature) ?? 0) + count);
  };
  note('race:after-fault', report.confirmedRaces);
  note('deadline:after-fault', report.confirmedDeadlines);
  note('sweep:fault-pair', report.confirmedPairs);
  note('sweep:timed-pair', report.confirmedTimedPairs);
  for (const { action, phase, fired, recovered } of report.byPhase) {
    note(`swept:${action}@${phase}`, fired);
    note(`recovered:${action}@${phase}`, recovered);
  }
  for (const [name, counts] of Object.entries(report.byFault)) {
    note(`swept:${name}`, counts.fired);
    note(`recovered:${name}`, counts.recovered);
  }
}

function searches(
  request: ExploratoryCampaignRequest,
  tally: TargetTally,
  target: ScenarioTarget,
  report: ExplorationBatchReport
): SearchBase[] {
  const bases = worthRepeating(report);
  if (report.plan.strategy === 'systematic')
    return bases.slice(0, SCHEDULE_BASES).map((base) => ({ base }));
  if (!request.strategies.includes('faults') || request.schedulesPerBase <= 0)
    return [];
  return targetOffers(
    bases,
    new Set(
      target.actions.flatMap(({ name, fault }) =>
        fault && target.maxSteps >= 2 ? [name] : []
      )
    ),
    tally.features,
    {
      perBase: request.schedulesPerBase,
      maxBases: SCHEDULE_BASES,
      network: target,
    }
  );
}

async function probeFault(
  search: FaultSearch,
  steps: number | undefined
): Promise<FaultReport> {
  const { base } = search;
  if (steps === undefined || base.timeline.length <= steps)
    return exploreFaults(search);
  const timeline = base.timeline.slice(0, steps);
  const kept = keepingSteps(base, [...timeline.keys()]);
  const scenario = present(kept[0], 'fault probe prefix');
  const report = await exploreFaults({
    ...search,
    base: { ...base, scenario, timeline },
  });
  return report.candidates === 0 ? exploreFaults(search) : report;
}

async function systematicSearch(
  request: ExploratoryCampaignRequest,
  state: ExploratoryCampaignState,
  options: Pick<FaultSearch, 'target' | 'expired' | 'limits' | 'base'>,
  tally: TargetTally
) {
  const { base } = options;
  const total = request.schedulesPerBase;
  const faults =
    request.strategies.includes('faults') && base.scenario.steps.length > 0;
  const deadlines = await exploreDeadlines({
    ...options,
    maxReplays: Math.floor(total / 3),
    observe: (outcome) => rememberReplay(state, tally, outcome, 'schedule'),
  });
  const remaining = total - deadlines.explored;
  const schedules = await exploreSchedules({
    ...options,
    scenario: base.scenario,
    deviations: 2,
    maxSchedules: faults ? Math.ceil(remaining / 2) : remaining,
    observe: (outcome) => rememberReplay(state, tally, outcome, 'schedule'),
  });
  tally.schedules += schedules.explored + deadlines.explored;
  tally.independentSchedules += schedules.skippedAsIndependent;
  const failures = [...schedules.failures, ...deadlines.failures];
  if (faults && schedules.explored < remaining && !options.expired()) {
    const report = await exploreFaults({
      ...options,
      maxReplays: remaining - schedules.explored,
      deadlines: total >= 6,
      pairs: total >= 6,
      races: total >= 6 && request.strategies.includes('races'),
      observe: (outcome) => rememberReplay(state, tally, outcome, 'fault'),
    });
    countFaults(tally, report);
    failures.push(...report.failures);
  }
  return failures;
}

async function searchBase(
  request: ExploratoryCampaignRequest,
  state: ExploratoryCampaignState,
  target: ScenarioTarget,
  { base, only, phase }: SearchBase
): Promise<readonly ScenarioOutcome[]> {
  const tally = tallyOf(state, target);
  const start = request.budget.now();
  const deadline = Math.min(request.deadlineMs, start + request.batchMs);
  const options = {
    target,
    expired: () => timeIsUp(request.budget, deadline),
    limits: request.budget.limits,
  };
  if (only !== undefined) {
    const report = await probeFault(
      {
        ...options,
        base,
        only,
        phase,
        maxReplays: 1,
        observe: (outcome) => rememberReplay(state, tally, outcome, 'fault'),
      },
      request.faultProbeSteps
    );
    countFaults(tally, report);
    tally.searchMs += request.budget.now() - start;
    return report.failures;
  }
  const failures = await systematicSearch(
    request,
    state,
    { ...options, base },
    tally
  );
  tally.searchMs += request.budget.now() - start;
  return failures;
}

async function searchAround(
  request: ExploratoryCampaignRequest,
  state: ExploratoryCampaignState,
  target: ScenarioTarget,
  report: ExplorationBatchReport
): Promise<void> {
  const bases = searches(request, tallyOf(state, target), target, report);
  for (const base of bases) {
    if (timeIsUp(request.budget, request.deadlineMs)) break;
    const failures = await searchBase(request, state, target, base);
    for (const outcome of failures)
      if (outcome.failure !== null)
        await record(request, state, target, {
          plan: base.only
            ? { ...report.plan, strategy: 'faults' }
            : report.plan,
          seed: report.seed,
          observed: {
            fingerprint: outcome.failure.fingerprint,
            original: outcome,
            smallest: outcome,
            shrinks: 0,
            replayPath: null,
          },
        });
  }
}

async function runBatch(
  request: ExploratoryCampaignRequest,
  state: ExploratoryCampaignState,
  target: ScenarioTarget,
  rng: Rng
): Promise<void> {
  const tally = tallyOf(state, target);
  const plan = planBatch(request, state, target, rng);
  const seed = Math.floor(rng.fork('seed').next() * SEED_LIMIT);
  const runs = runsFor(tally, request);
  request.observe(
    { type: 'started', batch: { target: target.id, plan, seed, runs } },
    state
  );
  const report = await exploreBatch({
    target,
    plan,
    seed,
    runs,
    maxShrinks: request.maxShrinks,
    now: request.budget.now,
    expired: () => timeIsUp(request.budget, request.deadlineMs),
    limits: request.budget.limits,
    suppressed: state.known,
    seen: tally.everSeen,
    playAhead: request.playAhead,
  });
  const novel = absorb(tally, report);
  for (const [fingerprint, count] of Object.entries(report.suppressed))
    state.recurrences[fingerprint] =
      (state.recurrences[fingerprint] ?? 0) + count;
  if (target.actions.length > 0)
    growExplorationCorpus(
      state.corpus,
      target.id,
      report.novel.slice(0, CORPUS_PER_BATCH).map(explorationCorpusEntry)
    );
  request.observe({ type: 'batch', report, novel }, state);
  for (const observed of report.discoveries)
    await record(request, state, target, { plan, seed: report.seed, observed });
  await auditSome(request, state, target, { report, rng: rng.fork('audit') });
  await searchAround(request, state, target, report);
}

const MOST_BATCHES = Number.MAX_SAFE_INTEGER;

export async function runExploratoryCampaign(
  request: ExploratoryCampaignRequest
): Promise<ExploratoryCampaignState> {
  const { maxBatches, goesOn = () => false } = request;
  const state = createExploratoryCampaignState(request);
  const root = createRng(request.seed);
  for (let batch = 0; batch < MOST_BATCHES; batch += 1) {
    if (batch >= maxBatches && !goesOn(state)) break;
    if (timeIsUp(request.budget, request.deadlineMs)) break;
    const rng = root.fork(`batch:${String(batch)}`);
    const target = chooseTarget(
      state,
      request.targets,
      request.emphasis,
      rng.fork('target')
    );
    if (target === null) break;
    state.batches += 1;
    await runBatch(request, state, target, rng);
  }
  return state;
}
