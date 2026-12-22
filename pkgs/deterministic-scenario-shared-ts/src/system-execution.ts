import { PropertyViolation } from '@pkgs/harness-root-shared-ts/checkpoint';
import type { DecisionPlan } from '@pkgs/harness-root-shared-ts/decisions';
import { NO_DECISIONS } from '@pkgs/harness-root-shared-ts/decisions';
import type { RunEvidence } from '@pkgs/harness-root-shared-ts/evidence';
import { ActionNotEnabled } from '@pkgs/harness-root-shared-ts/probe';
import type { FailureSite, ScenarioFailure, Verdict } from './failure';
import { describeFailure, JudgedError } from './failure';
import { decisionFeatures, faultFeatures } from './features';
import { isNoise } from './fidelity-gaps';
import { Stalled, withinLimits } from './limits';
import type { ScenarioOutcome } from './outcome';
import type { ScenarioSetup } from './scenario';
import type { SystemCatalog, SystemDefinition } from './system-definition';
import { invariantFor } from './system-definition';
import type { SystemSession } from './system-session';
import { checkInvariants, openSession } from './system-session';
import type { ExecutionLimits, FidelityGaps } from './target';
import { familyOf } from './target';

function judge<S>(definition: SystemDefinition<S>, error: unknown): Verdict {
  if (error instanceof JudgedError) return error.verdict;
  if (error instanceof PropertyViolation)
    return {
      kind: 'invariant',
      invariant: invariantFor(definition, error.property, error.message),
    };
  if (error instanceof Stalled) return { kind: 'stalled', invariant: null };
  if (error instanceof ActionNotEnabled)
    return { kind: 'generator', invariant: null };
  return { kind: 'crash', invariant: null };
}

function failureOf<S>(
  definition: SystemDefinition<S>,
  error: unknown,
  site: FailureSite
): ScenarioFailure {
  return describeFailure({
    family: familyOf(definition.id),
    ...judge(definition, error),
    error,
    site,
  });
}

type Attempt = { readonly error: unknown } | null;

async function attempt(body: () => Promise<void>): Promise<Attempt> {
  try {
    await body();
    return null;
  } catch (error) {
    return { error };
  }
}

function pinned(
  setup: ScenarioSetup,
  evidence: RunEvidence
): DecisionPlan | null {
  if (setup.fidelity !== 'in-process') return null;
  return {
    schedule: {
      rest: 'first',
      picks: evidence.decisions.schedule
        .filter(({ index }) => index > 0)
        .map(({ at, index }) => ({ at, index })),
    },
    network: { rest: 'reliable', picks: evidence.decisions.network },
  };
}

function invariantChecks<S>(
  session: SystemSession<S>,
  evidence: RunEvidence
): Readonly<Record<string, number>> {
  const checks: Record<string, number> = {};
  for (const { id, property } of session.catalog.definition.invariants)
    checks[id] =
      (session.checks.get(id) ?? 0) +
      (property === undefined ? 0 : (evidence.checks[property] ?? 0));
  return checks;
}

function outcomeOf<S>(args: {
  readonly session: SystemSession<S>;
  readonly evidence: RunEvidence;
  readonly virtualMs: number;
  readonly failure: ScenarioFailure | null;
}): ScenarioOutcome {
  const { session, evidence, failure } = args;
  const { catalog, setup } = session;
  const checks = invariantChecks(session, evidence);
  const features = new Set([
    ...session.features,
    ...faultFeatures(session.timeline, catalog.specs),
    ...decisionFeatures(evidence.decisions),
    ...Object.entries(checks).flatMap(([id, count]) =>
      count > 0 ? [`inv:${id}`] : []
    ),
  ]);
  return {
    scenario: {
      target: catalog.definition.id,
      fidelity: setup.fidelity,
      seed: setup.seed,
      input: setup.input,
      network: setup.network,
      steps: session.steps.slice(),
      decisions: pinned(setup, evidence),
    },
    failure,
    decisions: evidence.decisions,
    timeline: session.timeline,
    trace: evidence.trace,
    observed: session.memory.observed,
    features: [...features],
    checks,
    commands: {
      applied: session.timeline.length,
      skipped: session.tally.skipped,
      idle: session.tally.idle,
    },
    virtualMs: args.virtualMs,
    starvedAdvances: evidence.starvedAdvances,
  };
}

function unopened<S>(
  catalog: SystemCatalog<S>,
  setup: ScenarioSetup,
  error: unknown
): ScenarioOutcome {
  return {
    scenario: {
      target: catalog.definition.id,
      ...setup,
      steps: [],
    },
    failure: failureOf(catalog.definition, error, {
      phase: 'open',
      step: 0,
      action: null,
      virtualMs: 0,
    }),
    decisions: NO_DECISIONS,
    timeline: [],
    trace: [],
    observed: null,
    features: [],
    checks: {},
    commands: { applied: 0, skipped: 0, idle: 0 },
    virtualMs: 0,
    starvedAdvances: 0,
  };
}

export type SystemPlay<S> = {
  readonly catalog: SystemCatalog<S>;
  readonly setup: ScenarioSetup;
  readonly limits: ExecutionLimits | null;
  readonly drive: (session: SystemSession<S>) => Promise<void>;
};

async function settleSystem<S>(session: SystemSession<S>): Promise<void> {
  await session.catalog.definition.settle?.(session.probe);
  await checkInvariants(session, 'step');
  await checkInvariants(session, 'settled');
}

function siteOf<S>(
  session: SystemSession<S>,
  phase: FailureSite['phase'],
  virtualMs: number
): FailureSite {
  const last = session.steps.length - 1;
  return phase === 'steps'
    ? {
        phase,
        step: Math.max(0, last),
        action: session.steps[last]?.action ?? null,
        virtualMs,
      }
    : { phase, step: last + 1, action: null, virtualMs };
}

async function play<S>(
  session: SystemSession<S>,
  { drive, limits }: SystemPlay<S>
): Promise<{ readonly phase: FailureSite['phase']; readonly end: Attempt }> {
  const driven = await attempt(() =>
    withinLimits(limits, 'the scenario', () => drive(session))
  );
  if (driven !== null) return { phase: 'steps', end: driven };
  const settled = await attempt(() =>
    withinLimits(limits, 'settling', () => settleSystem(session))
  );
  return { phase: 'settle', end: settled };
}

async function closeSystem<S>(
  session: SystemSession<S>,
  gaps: FidelityGaps | undefined
): Promise<void> {
  const ended = await attempt(async () => {
    await session.handle.run[Symbol.asyncDispose]();
  });
  if (ended !== null && !isNoise(ended.error, gaps)) throw ended.error;
  await checkInvariants(session, 'closed');
}

export async function playSystem<S>(
  requested: SystemPlay<S>
): Promise<ScenarioOutcome> {
  const { catalog, setup, limits } = requested;
  const opened: { session?: SystemSession<S> } = {};
  const opening = await attempt(async () => {
    opened.session = await withinLimits(limits, 'opening the system', () =>
      openSession(catalog, setup)
    );
  });
  const { session } = opened;
  if (session === undefined) return unopened(catalog, setup, opening?.error);
  const played = await play(session, requested);
  const evidence = session.probe.evidence();
  const virtualMs = session.elapsedMs();
  const closing = await attempt(() =>
    withinLimits(limits, 'closing the system', () =>
      closeSystem(session, catalog.definition.gaps?.[setup.fidelity])
    )
  );
  const broken = played.end ?? closing;
  const phase = played.end === null ? 'close' : played.phase;
  return outcomeOf({
    session,
    evidence,
    virtualMs,
    failure:
      broken === null
        ? null
        : failureOf(
            catalog.definition,
            broken.error,
            siteOf(session, phase, virtualMs)
          ),
  });
}
