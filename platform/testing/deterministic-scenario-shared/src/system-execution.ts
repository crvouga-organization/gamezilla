import { PropertyViolation } from '@platform/test-runtime-shared/checkpoint';
import type { DecisionPlan } from '@platform/test-runtime-shared/decisions';
import { NO_DECISIONS } from '@platform/test-runtime-shared/decisions';
import type { RunEvidence } from '@platform/test-runtime-shared/evidence';
import { ActionNotEnabled } from '@platform/test-runtime-shared/probe';
import { Stalled, withinLimits } from '@platform/test-runtime-shared/timers';
import type { FailureSite, ScenarioFailure, Verdict } from './failure';
import { describeFailure, JudgedError } from './failure';
import {
  calendarFeatures,
  deadlineFeatures,
  decisionFeatures,
  faultFeatures,
} from './features';
import { isNoise } from './fidelity-gaps';
import type { ScenarioOutcome } from './outcome';
import type { ScenarioSetup } from './scenario';
import { HOME_ZONE, momentOf } from './scenario';
import type { SystemCatalog, SystemDefinition } from './system-definition';
import { invariantFor } from './system-definition';
import type { SystemSession } from './system-session';
import { checkInvariants, openSession } from './system-session';
import type { ExecutionLimits, FidelityGaps } from './target';
import { familyOf } from './target';
import type { Explained, UnseenFailures } from './unseen-failures';
import { watchUnseenFailures } from './unseen-failures';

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
  explained: Explained,
  site: FailureSite
): ScenarioFailure {
  return describeFailure({
    family: familyOf(definition.id),
    ...judge(definition, explained.error),
    ...explained,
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
    checks[id] = session.unsupported.has(id)
      ? 0
      : (session.checks.get(id) ?? 0) +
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
    ...deadlineFeatures(session.deadlines, session.timeline),
    ...faultFeatures(session.timeline, catalog.specs),
    ...decisionFeatures(evidence.decisions),
    ...calendarFeatures(
      setup.zone ?? HOME_ZONE,
      session.openedAt,
      session.openedAt + args.virtualMs
    ),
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
      ...momentOf(setup),
      network: setup.network,
      steps: session.steps.slice(),
      decisions: pinned(setup, evidence),
    },
    failure,
    decisions: evidence.decisions,
    timeline: session.timeline,
    ...(session.deadlines.length && { deadlines: session.deadlines }),
    trace: evidence.trace,
    observed: session.memory.observed,
    features: [...features],
    checks,
    ...(session.unsupported.size === 0
      ? {}
      : { unsupported: Object.fromEntries(session.unsupported) }),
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
  explained: Explained
): ScenarioOutcome {
  return {
    scenario: {
      target: catalog.definition.id,
      ...setup,
      steps: [],
    },
    failure: failureOf(catalog.definition, explained, {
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
  session.handle.internal.session.startRecovery?.();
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

async function closeSystem<S>(
  session: SystemSession<S>,
  gaps: FidelityGaps | undefined
): Promise<void> {
  const ended = await attempt(async () => {
    await session.handle.run[Symbol.asyncDispose]();
  });
  if (ended !== null && !isNoise(ended.error, gaps)) throw ended.error;
  const { unseen } = session.probe;
  await unseen.settle();
  unseen.check();
  await checkInvariants(session, 'closed');
}

type Execution<S> = {
  readonly session: SystemSession<S>;
  readonly finish: (driven: Attempt) => Promise<ScenarioOutcome>;
};

async function explanationOf(
  unseen: UnseenFailures,
  failed: Attempt
): Promise<Explained | null> {
  return failed === null ? null : unseen.explain(failed.error);
}

async function finishSystem<S>(
  session: SystemSession<S>,
  limits: ExecutionLimits | null,
  driven: Attempt
): Promise<ScenarioOutcome> {
  const { catalog, setup } = session;
  const settled =
    driven ??
    (await attempt(() =>
      withinLimits(limits, 'settling', () => settleSystem(session))
    ));
  const { unseen } = session.probe;
  const explained = await explanationOf(unseen, settled);
  const evidence = session.probe.evidence();
  const virtualMs = session.elapsedMs();
  const closing = await attempt(() =>
    withinLimits(limits, 'closing the system', () =>
      closeSystem(session, catalog.definition.gaps?.[setup.fidelity])
    )
  );
  const broken = explained ?? (await explanationOf(unseen, closing));
  const phase =
    driven !== null ? 'steps' : settled !== null ? 'settle' : 'close';
  return outcomeOf({
    session,
    evidence,
    virtualMs,
    failure:
      broken === null
        ? null
        : failureOf(
            catalog.definition,
            broken,
            siteOf(session, phase, virtualMs)
          ),
  });
}

export async function beginSystem<S>({
  catalog,
  setup,
  limits,
  driver,
}: Omit<SystemPlay<S>, 'drive'> & {
  readonly driver: 'script' | 'scenario';
}): Promise<Execution<S> | { readonly outcome: ScenarioOutcome }> {
  const unseen = watchUnseenFailures();
  try {
    const session = await withinLimits(limits, 'opening the system', () =>
      openSession(catalog, setup, driver, unseen)
    );
    let result: Promise<ScenarioOutcome> | undefined;
    return {
      session,
      finish: (driven) =>
        (result ??= finishSystem(session, limits, driven).finally(unseen.stop)),
    };
  } catch (error) {
    const explained = await unseen.explain(error);
    unseen.stop();
    return { outcome: unopened(catalog, setup, explained) };
  }
}

export async function playSystem<S>(
  requested: SystemPlay<S>
): Promise<ScenarioOutcome> {
  const execution = await beginSystem({ ...requested, driver: 'scenario' });
  if ('outcome' in execution) return execution.outcome;
  const driven = await attempt(() =>
    withinLimits(requested.limits, 'the scenario', () =>
      requested.drive(execution.session)
    )
  );
  return execution.finish(driven);
}
