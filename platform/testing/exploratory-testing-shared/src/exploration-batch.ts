import { assert } from '@platform/assert-shared/singleton';
import type { ScenarioFailure } from '@platform/deterministic-scenario-shared/failure';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { checkSeededProperty } from '@platform/property-shared/check-property';
import fc from 'fast-check';
import type { ExploratoryScenario } from './exploratory-scenarios';
import { exploratoryScenarios } from './exploratory-scenarios';
import type { ExplorationPlan } from './strategies';

export type ObservedFailure = {
  readonly fingerprint: string;
  readonly original: ScenarioOutcome;
  readonly smallest: ScenarioOutcome;
  readonly shrinks: number;
  readonly replayPath: string | null;
};

export type ExplorationBatchReport = {
  readonly target: string;
  readonly plan: ExplorationPlan;
  readonly seed: number;
  readonly scenarios: number;
  readonly shrinkScenarios: number;
  readonly suppressed: Readonly<Record<string, number>>;
  readonly commands: ScenarioOutcome['commands'];
  readonly virtualMs: number;
  readonly elapsedMs: number;
  readonly features: ReadonlyMap<string, number>;
  readonly checks: Readonly<Record<string, number>>;
  readonly novel: readonly ScenarioOutcome[];
  readonly latest: ScenarioOutcome | null;
  readonly discoveries: readonly ObservedFailure[];
  readonly interrupted: boolean;
};

export type GeneratedBatch = {
  readonly plan: ExplorationPlan;
  readonly seed: number;
  readonly runs: number;
  readonly maxShrinks: number;
  readonly limits: ExecutionLimits | null;
  readonly seen: ReadonlyMap<string, number>;
};

export type PlayAhead = (
  batch: GeneratedBatch
) => Promise<readonly ScenarioOutcome[]>;

export type ExplorationBatchRequest = GeneratedBatch & {
  readonly target: ScenarioTarget;
  readonly now: () => number;
  readonly expired: () => boolean;
  readonly suppressed: ReadonlySet<string>;
  readonly playAhead?: PlayAhead | undefined;
};

function scenariosIn(
  target: ScenarioTarget,
  { plan, limits, seen, maxShrinks }: GeneratedBatch
) {
  return fc.limitShrink(
    exploratoryScenarios(target, plan, limits, seen),
    maxShrinks
  );
}

export async function generatedScenarios(
  target: ScenarioTarget,
  batch: GeneratedBatch
): Promise<readonly ExploratoryScenario[]> {
  const generated: ExploratoryScenario[] = [];
  await checkSeededProperty(
    fc.asyncProperty(scenariosIn(target, batch), async (scenario) => {
      generated.push(scenario);
    }),
    { seed: batch.seed, numRuns: batch.runs }
  );
  assert.equals(generated.length, batch.runs, 'a batch generates every run');
  return generated;
}

async function playedAhead({
  playAhead,
  plan,
  seed,
  runs,
  maxShrinks,
  limits,
  seen,
}: ExplorationBatchRequest): Promise<Iterator<ScenarioOutcome>> {
  if (playAhead === undefined) return [].values();
  const outcomes = await playAhead({
    plan,
    seed,
    runs,
    maxShrinks,
    limits,
    seen,
  });
  assert.equals(outcomes.length, runs, 'every run of a batch is played ahead');
  return outcomes.values();
}

class CounterexampleFound extends Error {
  constructor(failure: ScenarioFailure) {
    assert.nonEmptyString(
      failure.fingerprint,
      'a counterexample has an identity'
    );
    super(`${failure.invariant ?? failure.kind}: ${failure.message}`);
    this.name = 'CounterexampleFound';
  }
}

type Ledger = {
  scenarios: number;
  shrinkScenarios: number;
  virtualMs: number;
  readonly commands: { applied: number; skipped: number; idle: number };
  readonly features: Map<string, number>;
  readonly checks: Record<string, number>;
  readonly suppressed: Record<string, number>;
  readonly novel: ScenarioOutcome[];
  readonly others: Map<string, ScenarioOutcome>;
  latest: ScenarioOutcome | null;
  held: { original: ScenarioOutcome; smallest: ScenarioOutcome } | null;
};

function createLedger(): Ledger {
  return {
    scenarios: 0,
    shrinkScenarios: 0,
    virtualMs: 0,
    commands: { applied: 0, skipped: 0, idle: 0 },
    features: new Map(),
    checks: {},
    suppressed: {},
    novel: [],
    others: new Map(),
    latest: null,
    held: null,
  };
}

function record(
  ledger: Ledger,
  outcome: ScenarioOutcome,
  seen: ReadonlyMap<string, number>
): void {
  if (ledger.held === null) ledger.scenarios += 1;
  else ledger.shrinkScenarios += 1;
  ledger.virtualMs += outcome.virtualMs;
  ledger.commands.applied += outcome.commands.applied;
  ledger.commands.skipped += outcome.commands.skipped;
  ledger.commands.idle += outcome.commands.idle;
  for (const [id, count] of Object.entries(outcome.checks))
    ledger.checks[id] = (ledger.checks[id] ?? 0) + count;
  let novel = false;
  for (const feature of outcome.features) {
    if (!seen.has(feature) && !ledger.features.has(feature)) novel = true;
    ledger.features.set(feature, (ledger.features.get(feature) ?? 0) + 1);
  }
  if (outcome.failure !== null) return;
  ledger.latest = outcome;
  if (novel) ledger.novel.push(outcome);
}

function accept(
  ledger: Ledger,
  outcome: ScenarioOutcome,
  suppressed: ReadonlySet<string>
): void {
  const { failure } = outcome;
  if (failure === null) return;
  const { fingerprint } = failure;
  if (suppressed.has(fingerprint)) {
    ledger.suppressed[fingerprint] = (ledger.suppressed[fingerprint] ?? 0) + 1;
    return;
  }
  const { held } = ledger;
  if (held === null) ledger.held = { original: outcome, smallest: outcome };
  else if (held.original.failure?.fingerprint === fingerprint)
    held.smallest = outcome;
  else {
    if (!ledger.others.has(fingerprint))
      ledger.others.set(fingerprint, outcome);
    return;
  }
  throw new CounterexampleFound(failure);
}

function discoveriesOf(
  ledger: Ledger,
  shrinks: number,
  replayPath: string | null
): readonly ObservedFailure[] {
  const { held } = ledger;
  const found: ObservedFailure[] = [];
  if (held?.original.failure)
    found.push({
      fingerprint: held.original.failure.fingerprint,
      ...held,
      shrinks,
      replayPath,
    });
  for (const [fingerprint, outcome] of ledger.others)
    found.push({
      fingerprint,
      original: outcome,
      smallest: outcome,
      shrinks: 0,
      replayPath: null,
    });
  return found;
}

export async function exploreBatch(
  request: ExplorationBatchRequest
): Promise<ExplorationBatchReport> {
  const { target, plan, now, suppressed } = request;
  const ledger = createLedger();
  const startedAt = now();
  const ahead = await playedAhead(request);
  const property = fc.asyncProperty(
    scenariosIn(target, request),
    async (generated: ExploratoryScenario) => {
      if (request.expired()) throw new fc.PreconditionFailure(true);
      const known = ledger.held === null ? ahead.next() : null;
      const outcome =
        known === null || known.done || known.value.failure !== null
          ? await generated.execute()
          : known.value;
      record(ledger, outcome, request.seen);
      accept(ledger, outcome, suppressed);
    }
  );
  const details = await checkSeededProperty(property, {
    seed: request.seed,
    numRuns: request.runs,
  });
  if (details.failed && !details.interrupted && ledger.held === null)
    throw details.errorInstance;
  return {
    target: target.id,
    plan,
    seed: request.seed,
    scenarios: ledger.scenarios,
    shrinkScenarios: ledger.shrinkScenarios,
    suppressed: ledger.suppressed,
    commands: ledger.commands,
    virtualMs: ledger.virtualMs,
    elapsedMs: now() - startedAt,
    features: ledger.features,
    checks: ledger.checks,
    novel: ledger.novel,
    latest: ledger.latest,
    discoveries: discoveriesOf(
      ledger,
      details.numShrinks,
      details.counterexamplePath
    ),
    interrupted: details.interrupted,
  };
}
