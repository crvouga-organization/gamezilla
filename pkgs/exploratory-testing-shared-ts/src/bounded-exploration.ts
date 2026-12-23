import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { performedFeature } from '@pkgs/deterministic-scenario-shared-ts/features';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { catalogProblems } from '@pkgs/deterministic-scenario-shared-ts/target';
import { runExploratoryCampaign } from './exploratory-campaign';
import type { TargetTally } from './exploratory-campaign-state';
import { tallyOf } from './exploratory-campaign-state';
import type { ExploratoryFinding } from './exploratory-finding';
import type { ExplorationStrategy } from './strategies';
import { EXPLORATION_STRATEGIES } from './strategies';

export type ExplorationBounds = {
  readonly seed: string;
  readonly batches: number;
  readonly scenariosPerBatch: number;
  readonly strategies?: readonly ExplorationStrategy[];
  readonly auditShare?: number;
  readonly schedulesPerBase?: number;
  readonly minimizingReplays?: number;
};

export type BoundedExploration = {
  readonly target: string;
  readonly tally: TargetTally;
  readonly findings: readonly ExploratoryFinding[];
  readonly problems: readonly string[];
};

const SKIPPED_LIMIT = 0.5;
const AUDIT_SHARE = 0.5;
const SCHEDULES_PER_BASE = 60;
const MINIMIZING_REPLAYS = 400;
const MOST_SHRINKS = 200;

function findingText(finding: ExploratoryFinding): string {
  const { failure, minimized, classification } = finding;
  return [
    `${finding.target.id} broke ${failure.invariant ?? failure.kind} (${classification.finding}): ${failure.message}`,
    `replay: ${JSON.stringify(minimized.scenario)}`,
  ].join('\n');
}

function coverageProblems(
  target: ScenarioTarget,
  tally: TargetTally
): readonly string[] {
  const problems: string[] = [];
  for (const { id } of target.invariants)
    if ((tally.checks[id] ?? 0) === 0)
      problems.push(`${target.id}: ${id} was never evaluated`);
  for (const { name } of target.actions)
    if (!tally.features.has(performedFeature(name)))
      problems.push(`${target.id}: ${name} was never performed`);
  const proposed = tally.applied + tally.skipped;
  if (proposed > 0 && tally.skipped / proposed > SKIPPED_LIMIT)
    problems.push(
      `${target.id}: ${String(tally.skipped)} of ${String(proposed)} generated commands were skipped`
    );
  return problems;
}

export async function exploreWithinBounds(
  target: ScenarioTarget,
  budget: ExplorationBounds
): Promise<BoundedExploration> {
  assert.positiveInteger(
    budget.batches,
    'exploration needs a positive number of batches'
  );
  assert.positiveInteger(
    budget.scenariosPerBatch,
    'exploration needs a positive number of scenarios per batch'
  );
  assert.positiveInteger(
    target.maxSteps,
    'exploration needs a positive limit on steps'
  );
  const maxReplays = budget.minimizingReplays ?? MINIMIZING_REPLAYS;
  const state = await runExploratoryCampaign({
    targets: [target],
    emphasis: new Map(),
    strategies: budget.strategies ?? EXPLORATION_STRATEGIES,
    seed: budget.seed,
    deadlineMs: Number.POSITIVE_INFINITY,
    batchMs: Number.POSITIVE_INFINITY,
    maxRuns: budget.scenariosPerBatch,
    maxBatches: budget.batches,
    maxShrinks: Math.min(MOST_SHRINKS, maxReplays),
    auditShare: budget.auditShare ?? AUDIT_SHARE,
    schedulesPerBase: budget.schedulesPerBase ?? SCHEDULES_PER_BASE,
    corpus: [],
    coverage: new Map(),
    known: new Set(),
    budget: {
      now: () => 0,
      limits: null,
      minimizeMs: Number.POSITIVE_INFINITY,
      maxReplays,
      confirmations: 3,
    },
    observe: () => undefined,
  });
  const tally = tallyOf(state, target);
  assert.nonNegativeInteger(
    tally.scenarios,
    'the number of scenarios run must be a non-negative integer'
  );
  return {
    target: target.id,
    tally,
    findings: state.findings,
    problems: [
      ...catalogProblems(target),
      ...state.findings.map(findingText),
      ...coverageProblems(target, tally),
    ],
  };
}
