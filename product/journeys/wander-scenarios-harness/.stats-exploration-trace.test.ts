import { test, expect } from 'bun:test'; import { WANDER_TARGETS } from './src/targets'
import { assert } from '@platform/assert-shared/singleton';
import { performedFeature } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { catalogProblems } from '@platform/deterministic-scenario-shared/target';
import { runExploratoryCampaign } from '@platform/exploratory-testing-shared/exploratory-campaign';
import type { TargetTally } from '@platform/exploratory-testing-shared/exploratory-campaign-state';
import { tallyOf } from '@platform/exploratory-testing-shared/exploratory-campaign-state';
import type { ExploratoryFinding } from '@platform/exploratory-testing-shared/exploratory-finding';
import type { ExplorationStrategy } from '@platform/exploratory-testing-shared/strategies';
import { EXPLORATION_STRATEGIES, faultCoverage } from '@platform/exploratory-testing-shared/strategies';

export type ExplorationBounds = {
  readonly seed: string;
  readonly batches: number;
  readonly furtherBatches?: number;
  readonly scenariosPerBatch: number;
  readonly strategies?: readonly ExplorationStrategy[];
  readonly auditShare?: number;
  readonly schedulesPerBase?: number;
  readonly faultProbeSteps?: number;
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

const isPerformed = ({ features }: TargetTally, action: string): boolean =>
  features.has(performedFeature(action));

function findingText(finding: ExploratoryFinding): string {
  const { failure, minimized, classification } = finding;
  return [
    `${finding.target.id} broke ${failure.invariant ?? failure.kind} (${classification.finding}): ${failure.message}`,
    `replay: ${JSON.stringify(minimized.scenario)}`,
  ].join('\n');
}

function faultProblems(target: ScenarioTarget, tally: TargetTally) {
  const problems: string[] = [];
  const {
    withoutWork,
    unmonitored,
    unreached,
    notFired,
    unswept,
    unsweptPhases,
    uncheckedRecovery,
  } = faultCoverage(
    {
      actions: target.actions.map(({ name }) => name),
      networks: Object.keys(target.networks),
      faults: target.actions.flatMap(({ name, fault }) =>
        fault === null ? [] : [name]
      ),
    },
    (feature) => tally.features.has(feature)
  );
  for (const fault of withoutWork)
    problems.push(`${target.id}: no ordinary command followed ${fault}`);
  for (const fault of unmonitored)
    problems.push(`${target.id}: no injection monitor for ${fault}`);
  for (const fault of unreached)
    problems.push(`${target.id}: no injection site reached for ${fault}`);
  for (const fault of notFired)
    problems.push(`${target.id}: ${fault} never fired`);
  for (const phase of unsweptPhases)
    problems.push(`${target.id}: no confirmed sweep for ${phase}`);
  for (const fault of unswept)
    problems.push(`${target.id}: no confirmed sweep for ${fault}`);
  if (
    target.invariants.some(
      (rule) => rule.timing === 'settled' && rule.trust === 'proven'
    )
  )
    for (const name of uncheckedRecovery)
      problems.push(`${target.id}: no checked recovery after ${name}`);
  return problems;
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
    if (!isPerformed(tally, name))
      problems.push(`${target.id}: ${name} was never performed`);
  problems.push(...faultProblems(target, tally));
  const proposed = tally.applied + tally.skipped;
  if (proposed > 0 && tally.skipped / proposed > SKIPPED_LIMIT)
    problems.push(
      `${target.id}: ${String(tally.skipped)} of ${String(proposed)} generated commands were skipped`
    );
  return problems;
}

function checkBounds(target: ScenarioTarget, budget: ExplorationBounds): void {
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
  if (budget.furtherBatches !== undefined)
    assert.nonNegativeInteger(
      budget.furtherBatches,
      'an exploration may go on for a number of batches'
    );
  if (budget.faultProbeSteps !== undefined)
    assert.positiveInteger(budget.faultProbeSteps, 'a fault probe needs work');
}

export async function exploreWithinBounds(
  target: ScenarioTarget,
  budget: ExplorationBounds
): Promise<BoundedExploration> {
  checkBounds(target, budget);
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
    goesOn: (soFar) =>
      soFar.batches < budget.batches + (budget.furtherBatches ?? 0) &&
      soFar.findings.length === 0 &&
      coverageProblems(target, tallyOf(soFar, target)).length > 0,
    maxShrinks: Math.min(MOST_SHRINKS, maxReplays),
    auditShare: budget.auditShare ?? AUDIT_SHARE,
    schedulesPerBase: budget.schedulesPerBase ?? SCHEDULES_PER_BASE,
    faultProbeSteps: budget.faultProbeSteps,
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
    observe: e => console.log('TRACE',performance.now(),e.type, e.type==='started'?e.batch.seed:e.type==='batch'?e.report.discoveries.map(d=>d.fingerprint):JSON.stringify(e.finding.minimized.scenario)),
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
test('diagnose exploration',async()=>{const result = await exploreWithinBounds(WANDER_TARGETS[0],{ furtherBatches:6,
  seed: 'pull-request-1',
  batches: 12,
  scenariosPerBatch: 1,
  strategies: ['stateful', 'faults'],
  faultProbeSteps: 8,
  auditShare: 0,
  minimizingReplays: 10,
});
expect(result.problems).toEqual([])})
