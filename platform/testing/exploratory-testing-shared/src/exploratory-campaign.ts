import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { createRng } from '@platform/test-runtime-shared/rng';
import type {
  ExplorationBatchReport,
  ObservedFailure,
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
import { exploreSchedules } from './schedule-exploration';
import type { ExplorationPlan, ExplorationStrategy } from './strategies';
import { planExploration } from './strategies';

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
  readonly maxShrinks: number;
  readonly auditShare: number;
  readonly schedulesPerBase: number;
  readonly corpus: readonly ExplorationCorpusEntry[];
  readonly coverage: StoredCoverage;
  readonly known: ReadonlySet<string>;
  readonly budget: InvestigationBudget;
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
  const strategy = chooseStrategy({
    target,
    tally,
    allowed: request.strategies,
    hasCorpus: corpus.length > 0,
    rng: rng.fork('strategy'),
  });
  const plan = planExploration(strategy, {
    target,
    corpus,
    rng: rng.fork('plan'),
    seen: tally.everSeen,
  });
  return avoiding(plan, tally, rng.fork('avoid'));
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

async function searchAround(
  request: ExploratoryCampaignRequest,
  state: ExploratoryCampaignState,
  target: ScenarioTarget,
  report: ExplorationBatchReport
): Promise<void> {
  const tally = tallyOf(state, target);
  const bases = worthRepeating(report).slice(0, SCHEDULE_BASES);
  for (const base of bases) {
    const startedAt = request.budget.now();
    const deadlineMs = Math.min(
      request.deadlineMs,
      startedAt + request.batchMs
    );
    const search = await exploreSchedules({
      target,
      scenario: base.scenario,
      deviations: 2,
      maxSchedules: request.schedulesPerBase,
      expired: () => timeIsUp(request.budget, deadlineMs),
      limits: request.budget.limits,
    });
    tally.schedules += search.explored;
    tally.independentSchedules += search.skippedAsIndependent;
    tally.elapsedMs += request.budget.now() - startedAt;
    for (const outcome of search.failures)
      if (outcome.failure !== null)
        await record(request, state, target, {
          plan: report.plan,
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
  if (plan.strategy === 'systematic')
    await searchAround(request, state, target, report);
}

export async function runExploratoryCampaign(
  request: ExploratoryCampaignRequest
): Promise<ExploratoryCampaignState> {
  const state = createExploratoryCampaignState(request);
  const root = createRng(request.seed);
  for (let batch = 0; batch < request.maxBatches; batch++) {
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
