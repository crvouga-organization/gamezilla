import { present } from '@platform/assert-shared/present';
import type { DecisionLog } from '@platform/test-runtime-shared/decisions';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { runEvidence } from '@platform/test-runtime-shared/evidence';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { RunHandle } from '@platform/test-runtime-shared/run';
import {
  applyRecordedAction,
  openRun,
} from '@platform/test-runtime-shared/run';
import type {
  Capability,
  Moment,
} from '@platform/test-runtime-shared/runtime-types';
import { JudgedError } from './failure';
import {
  abstractState,
  changedKeys,
  performedFeature,
  stepFeatures,
} from './features';
import type { Deadlines, TimelineEntry } from './outcome';
import type { ScenarioSetup, ScenarioStep } from './scenario';
import { HOME_ZONE, momentOf } from './scenario';
import type { ScenarioProbe, SystemCatalog } from './system-definition';
import { commandsOf, ELAPSE, overlapping, TOGETHER } from './system-definition';
import type { InvariantTiming } from './target';
import type { UnseenFailures } from './unseen-failures';

export type SystemSession<S> = {
  readonly catalog: SystemCatalog<S>;
  readonly setup: ScenarioSetup;
  readonly handle: RunHandle<S>;
  readonly openedAt: number;
  readonly elapsedMs: () => number;
  readonly probe: ScenarioProbe<S>;
  readonly steps: ScenarioStep[];
  readonly timeline: TimelineEntry[];
  readonly deadlines: Deadlines[];
  readonly features: Set<string>;
  readonly checks: Map<string, number>;
  readonly unsupported: ReadonlyMap<string, string>;
  readonly tally: { skipped: number; idle: number };
  readonly memory: { state: ReadonlyMap<string, string>; observed: unknown };
};

async function generating<T>(what: string, body: () => Promise<T>): Promise<T> {
  try {
    return await body();
  } catch (error) {
    throw new JudgedError(what, { kind: 'generator', invariant: null }, error);
  }
}

async function observeSystem<S>(session: {
  readonly catalog: SystemCatalog<S>;
  readonly handle: RunHandle<S>;
}): Promise<Readonly<Record<string, unknown>>> {
  const { observe: read } = session.catalog.definition;
  if (read !== undefined) return read(session.handle.internal.surface);
  return session.handle.internal.transitions.at(-1)?.after ?? {};
}

type Driver = 'script' | 'scenario';

function checksFor<S>(
  { definition }: SystemCatalog<S>,
  { fidelity }: ScenarioSetup,
  driver: Driver,
  unsupported: Map<string, string>
): (caps: ReadonlySet<Capability>) => ReadonlySet<string> {
  const gaps = definition.gaps?.[fidelity]?.observations;
  return (caps) => {
    const properties = new Set<string>();
    for (const { id, property, needs, trust } of definition.invariants) {
      const reason = gaps?.[id];
      const absent = needs.filter((need) => !caps.has(need));
      if (reason !== undefined) unsupported.set(id, reason);
      else if (absent.length > 0)
        unsupported.set(id, `runtime lacks ${absent.join(', ')}`);
      else if (driver === 'script' && trust === 'provisional')
        unsupported.set(id, 'provisional checks do not gate authored steps');
      else if (property !== undefined) properties.add(property);
    }
    return properties;
  };
}

function momentFor(setup: ScenarioSetup, driver: Driver): Moment {
  const isPlayedAnywhere =
    driver === 'scenario' && setup.fidelity === 'in-process';
  return {
    ...(isPlayedAnywhere ? { zone: HOME_ZONE } : {}),
    ...momentOf(setup),
  };
}

export async function openSession<S>(
  catalog: SystemCatalog<S>,
  setup: ScenarioSetup,
  driver: Driver,
  unseen: UnseenFailures
): Promise<SystemSession<S>> {
  const { definition } = catalog;
  const unsupported = new Map<string, string>();
  const handle = await openRun(definition.system, {
    seed: setup.seed,
    propertiesFor: checksFor(catalog, setup, driver, unsupported),
    runtime: definition.runtimes?.[setup.fidelity],
    args: setup.input ?? undefined,
    ...(setup.decisions === null ? {} : { decisions: setup.decisions }),
    moment: momentFor(setup, driver),
  });
  try {
    await definition.prepare?.(handle.run);
    return await initializeSession(catalog, setup, handle, {
      unsupported,
      unseen,
    });
  } catch (error) {
    await handle.run[Symbol.asyncDispose]();
    throw error;
  }
}

async function initializeSession<S>(
  catalog: SystemCatalog<S>,
  setup: ScenarioSetup,
  handle: RunHandle<S>,
  {
    unsupported,
    unseen,
  }: Pick<SystemSession<S>, 'unsupported'> & {
    readonly unseen: UnseenFailures;
  }
): Promise<SystemSession<S>> {
  if (setup.network !== null)
    handle.internal.session.network.setFaults(setup.network);
  const observed = await observeSystem({ catalog, handle });
  const timeline: TimelineEntry[] = [];
  const { clock } = handle.internal.session.ports;
  const openedAt = clock.now();
  const session: SystemSession<S> = {
    deadlines: [],
    catalog,
    setup,
    handle,
    openedAt,
    elapsedMs: () => clock.now() - openedAt,
    probe: {
      run: handle.run,
      surface: handle.internal.surface,
      evidence: () => runEvidence(handle.run),
      timeline,
      unseen,
    },
    steps: [],
    timeline,
    features: new Set(),
    checks: new Map(),
    unsupported,
    tally: { skipped: 0, idle: 0 },
    memory: { state: abstractState(observed), observed },
  };
  noteDeadlines(session);
  return session;
}

function noteDeadlines<S>({
  catalog,
  handle,
  setup,
  timeline,
  deadlines,
}: SystemSession<S>) {
  const { elapse } = catalog.definition;
  if (!elapse || setup.fidelity !== 'in-process') return;
  const delaysMs = handle.internal.session.scheduler.underlying.futureDelays(
    elapse.maxMs
  );
  if (delaysMs.length) deadlines.push({ at: timeline.length, delaysMs });
}

async function isEnabled<S>(
  { catalog, setup, handle }: SystemSession<S>,
  action: CatalogAction<S>
): Promise<boolean> {
  const missing = catalog.definition.gaps?.[setup.fidelity]?.actions;
  if (missing?.[action.name] !== undefined) return false;
  return action.enabled(handle.internal.surface);
}

async function weightNow<S>(
  session: SystemSession<S>,
  action: CatalogAction<S>
): Promise<number> {
  if (!(await isEnabled(session, action))) return 0;
  return Math.max(0, await action.weight(session.handle.internal.surface));
}

async function drawArgs<S>(
  session: SystemSession<S>,
  action: CatalogAction<S>,
  rng: Rng
): Promise<readonly JsonValue[]> {
  if (action.sample === undefined)
    return (action.args ?? []).map((arg) => assertJsonValue(arg));
  const sampler = await action.sample(session.handle.internal.surface);
  const drawn = await sampler(rng);
  const args: readonly unknown[] = Array.isArray(drawn) ? drawn : [drawn];
  return args.map((arg) => assertJsonValue(arg));
}

async function pickEnabled<S>(
  session: SystemSession<S>,
  names: readonly string[],
  rng: Rng
): Promise<CatalogAction<S> | null> {
  const enabled: { action: CatalogAction<S>; weight: number }[] = [];
  for (const name of names) {
    const action = session.catalog.actions.get(name);
    if (!action?.pool) continue;
    const weight = await weightNow(session, action);
    if (weight > 0) enabled.push({ action, weight });
  }
  const total = enabled.reduce((sum, { weight }) => sum + weight, 0);
  let remaining = rng.next() * total;
  for (const { action, weight } of enabled) {
    remaining -= weight;
    if (remaining < 0) return action;
  }
  return enabled.at(-1)?.action ?? null;
}

export function proposeStep<S>(
  session: SystemSession<S>,
  names: readonly string[],
  rng: Rng
): Promise<ScenarioStep | null> {
  return generating(`choosing among ${names.join(', ')}`, async () => {
    const action = await pickEnabled(session, names, rng.fork('action'));
    if (action === null) return null;
    return {
      action: action.name,
      args: await drawArgs(session, action, rng.fork(`args:${action.name}`)),
    };
  });
}

function branchesEnabled<S>(
  session: SystemSession<S>,
  step: ScenarioStep
): Promise<boolean> {
  return generating(`checking ${step.action}`, async () => {
    if (step.action === ELAPSE) return true;
    const steps = commandsOf(step);
    for (const command of steps) {
      const { action: name } = command;
      if (
        session.catalog.definition.enabled?.(session.probe.surface, command) ===
        false
      )
        return false;
      const action = session.catalog.actions.get(name);
      if (action === undefined)
        throw new Error(`${session.catalog.definition.id} has no ${name}`);
      if (!(await isEnabled(session, action))) return false;
    }
    return steps.length > 0;
  });
}

async function performStep<S>(
  session: SystemSession<S>,
  step: ScenarioStep
): Promise<void> {
  if (step.action === ELAPSE) {
    await session.handle.run.advanceTime(Number(step.args[0]));
    return;
  }
  const action =
    step.action === TOGETHER
      ? defineAction(overlapping(session.catalog))
      : present(session.catalog.actions.get(step.action), step.action);
  await applyRecordedAction(session.handle.internal, action, step.args);
}

export async function checkInvariants<S>(
  session: SystemSession<S>,
  timing: InvariantTiming
): Promise<void> {
  for (const invariant of session.catalog.definition.invariants) {
    if (
      invariant.timing !== timing ||
      invariant.check === undefined ||
      session.unsupported.has(invariant.id)
    )
      continue;
    session.checks.set(
      invariant.id,
      (session.checks.get(invariant.id) ?? 0) + 1
    );
    try {
      await invariant.check(session.probe);
    } catch (error) {
      if (error instanceof JudgedError) throw error;
      throw new JudgedError(
        `invariant ${invariant.id} is broken`,
        { kind: 'invariant', invariant: invariant.id },
        error
      );
    }
  }
}

type Progress = { readonly messages: number; readonly choices: number };

function progressOf({ sent, schedule }: DecisionLog): Progress {
  return { messages: sent.length, choices: schedule.length };
}

function spansBetween(
  before: Progress,
  after: Progress
): Pick<TimelineEntry, 'messages' | 'choices'> {
  return {
    messages: { from: before.messages, to: after.messages },
    choices: { from: before.choices, to: after.choices },
  };
}

export async function takeStep<S>(
  session: SystemSession<S>,
  step: ScenarioStep
): Promise<boolean> {
  if (!(await branchesEnabled(session, step))) {
    session.tally.skipped += 1;
    return false;
  }
  const fromMs = session.elapsedMs();
  const { decisions } = session.handle.internal.session;
  const started = progressOf(decisions());
  const previous = session.steps.at(-1)?.action ?? null;
  session.steps.push(step);
  const finish = session.catalog.definition.watchFaults?.(
    session.probe.surface,
    step,
    session.steps.length === 1
  );
  await performStep(session, step);
  const sites = finish?.();
  const observed = await observeSystem(session);
  const after = abstractState(observed);
  const before = session.memory.state;
  const changed = changedKeys(before, after);
  session.timeline.push({
    ...(sites === undefined ? {} : { sites }),
    step: session.timeline.length,
    action: step.action,
    args: step.args,
    fromMs,
    toMs: session.elapsedMs(),
    changed,
    ...spansBetween(started, progressOf(decisions())),
  });
  if (after.size > 0 && changed.length === 0) session.tally.idle += 1;
  for (const feature of stepFeatures({
    action: step.action,
    previous,
    before,
    after,
  }))
    session.features.add(feature);
  for (const { action } of commandsOf(step))
    session.features.add(performedFeature(action));
  session.memory.state = after;
  session.memory.observed = observed;
  await checkInvariants(session, 'step');
  noteDeadlines(session);
  return true;
}
