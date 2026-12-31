import { DEFAULT_CONFIG } from '@platform/db-indexes-shared/config';
import { planIndexes } from '@platform/db-indexes-shared/plan';
import { reconcileIndexes } from '@platform/db-indexes-shared/reconcile';
import type {
  DbPort,
  IndexPlan,
  PlanAction,
  ReconcileReport,
} from '@platform/db-indexes-shared/types';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { HarnessCrashError } from './crash-error';
import { HarnessDb } from './db';
import { mixedSafetyFixture } from './index-mixed-fixture';
import { PLANNING_FIXTURES, planningFixture } from './index-planning-fixtures';
import type { SafetyFixture } from './index-safety-fixtures';
import {
  FAULT_FIXTURES,
  SAFETY_DAY_MS,
  SAFETY_FIXTURES,
  SAFETY_NOW,
  safetyFixture,
} from './index-safety-fixtures';
import { SAFETY_INVARIANTS } from './index-safety-invariants';
import type { Tuning } from './index-tuning';
import {
  isLookup,
  predictTuning,
  TUNING_ACTIONS,
  tuningFixture,
} from './index-tuning';

export type IndexParts = {
  readonly portOf?: (port: DbPort) => DbPort;
  readonly reconcileWith?: typeof reconcileIndexes;
};

export type IndexSafety = {
  readonly session: Session;
  readonly parts: IndexParts;
  readonly sites: FaultRecorder;
  name: string | null;
  tuning: Tuning | null;
  clock: Session['ports']['clock'];
  db: HarnessDb;
  fixture: SafetyFixture;
  deadlineMs: number;
  faultConsumed: boolean;
  writes: {
    readonly kind: PlanAction['kind'] | 'meta';
    readonly name: string;
  }[];
  report: ReconcileReport | null;
  plan: IndexPlan | null;
  before: string;
  planningChanged: boolean;
  interruptAt: number | null;
  interruptAfter: boolean;
  error: string | null;
};

export async function safetySnapshot(s: IndexSafety): Promise<string> {
  return JSON.stringify({
    indexes: await s.db.introspectIndexes(),
    metas: await s.db.readOwnedMeta(),
    usage: await s.db.readIndexUsage(),
  });
}

async function interruptedWrite<T>(
  s: IndexSafety,
  fn: () => Promise<T>
): Promise<T> {
  const position = s.writes.length;
  const boundary = (after: boolean) => {
    if (s.name !== MIXED || position > LAST_WRITE) return;
    const fired = s.interruptAt === position && s.interruptAfter === after;
    s.sites.visit(setWriteInterruption.name, [position, after], fired);
    if (fired)
      throw new HarnessCrashError(
        after ? 'after persisted write' : 'before persisted write'
      );
  };
  boundary(false);
  const result = await fn();
  boundary(true);
  return result;
}

function takeBuildFault(s: IndexSafety) {
  if (s.faultConsumed) return 'none';
  if (canArmBuild(s))
    for (const name of FAULT_FIXTURES)
      s.sites.visit(selectBuildFault.name, [name], false);
  const { fault } = s.fixture;
  s.faultConsumed = true;
  if (fault === 'before' || fault === 'deferred' || fault === 'failed')
    s.sites.visit(selectBuildFault.name, [s.name], true);
  return fault;
}

async function executeSafetyAction(
  s: IndexSafety,
  action: PlanAction,
  deadline: number
) {
  s.writes.push({ kind: action.kind, name: action.name });
  const fault = takeBuildFault(s);
  if (fault === 'before')
    return { status: 'crashed' as const, reason: 'before commit' };
  if (fault === 'deferred')
    return { status: 'deferred' as const, reason: 'lock_timeout' };
  if (fault === 'failed')
    return { status: 'failed' as const, reason: 'build rejected' };
  const result = await interruptedWrite(s, () =>
    s.db.execute(action, deadline)
  ).catch((error: unknown) => {
    if (!(error instanceof HarnessCrashError)) throw error;
    return { status: 'crashed' as const, reason: error.message };
  });
  if (fault === 'invalid') s.db.markInvalid(action.name);
  if (fault === 'after' || fault === 'invalid') {
    s.sites.visit(selectBuildFault.name, [s.name], true);
    return { status: 'crashed' as const, reason: 'after commit' };
  }
  return result;
}

function safetyPort(s: IndexSafety): DbPort {
  const port: DbPort = {
    introspectIndexes: () => s.db.introspectIndexes(),
    introspectTables: () => s.db.introspectTables(),
    readOwnedMeta: () => s.db.readOwnedMeta(),
    readIndexUsage: () =>
      s.fixture.missingUsage ? Promise.resolve([]) : s.db.readIndexUsage(),
    parseStatement: (sql) => s.db.parseStatement(sql),
    evaluateCandidates: (statements, candidates) =>
      s.db.evaluateCandidates(statements, candidates),
    writeOwnedMeta: (meta) => {
      s.writes.push({ kind: 'meta', name: meta.name });
      return interruptedWrite(s, () => s.db.writeOwnedMeta(meta));
    },
    execute: (action, deadline) => executeSafetyAction(s, action, deadline),
    holdReconcileLease: (owner, ttlMs) => s.db.holdReconcileLease(owner, ttlMs),
    releaseReconcileLease: (owner) => s.db.releaseReconcileLease(owner),
  };
  return s.parts.portOf?.(port) ?? port;
}

const RUN_BUDGET = 60_000;
const CHANGING = 'changing workload';
const MIXED = 'mixed reconciliation';
const LAST_WRITE = 5;
const FIXTURES = [CHANGING, MIXED, ...SAFETY_FIXTURES, ...PLANNING_FIXTURES];

function fixtureFor(name: string): SafetyFixture {
  if (name === CHANGING) return tuningFixture();
  if (name === MIXED) return mixedSafetyFixture();
  return planningFixture(name) ?? safetyFixture(name);
}

function initial(
  session: Session,
  parts: IndexParts,
  name: string | null = null,
  sites = createFaultRecorder()
): IndexSafety {
  const fixture = fixtureFor(name ?? 'new build');
  const atRetirement =
    name === 'retirement begins' || name === 'shadowing leftover';
  const offset = (atRetirement ? 0 : SAFETY_NOW) - session.ports.clock.now();
  const clock = { now: () => session.ports.clock.now() + offset };
  return {
    session,
    parts,
    sites,
    name,
    tuning: null,
    fixture,
    clock,
    db: new HarnessDb({ ...fixture.seed, clock }),
    deadlineMs: RUN_BUDGET,
    faultConsumed: false,
    writes: [],
    report: null,
    plan: null,
    before: '',
    planningChanged: false,
    interruptAt: null,
    interruptAfter: false,
    error: null,
  };
}

async function select(s: IndexSafety, name: string): Promise<void> {
  Object.assign(s, initial(s.session, s.parts, name, s.sites));
  if (name === CHANGING)
    s.tuning = {
      indexes: new Map(),
      declared: [],
      teamIndex: false,
      changed: false,
    };
  s.before = await safetySnapshot(s);
}

export const selectSafetyFixture = defineAction({
  name: 'select-safety-fixture',
  enabled: (s: IndexSafety) =>
    s.name === null || (s.tuning === null && s.report?.remaining.length === 0),
  sample: () =>
    gen(
      fc.tuple(
        fc.oneof(
          fc.constant(CHANGING),
          fc.constant(MIXED),
          fc.constant('new build'),
          fc.constantFrom(...FIXTURES)
        )
      )
    ),
  act: select,
});

function canArmBuild(s: IndexSafety): boolean {
  return s.name === 'new build' && !s.faultConsumed;
}

export const selectBuildFault = defineAction({
  name: 'select-build-fault',
  enabled: (s: IndexSafety) => s.name === null || canArmBuild(s),
  sample: () => gen(fc.tuple(fc.constantFrom(...FAULT_FIXTURES))),
  act: async (s: IndexSafety, name: string) => {
    if (!canArmBuild(s)) return select(s, name);
    s.name = name;
    s.fixture = { ...s.fixture, fault: safetyFixture(name).fault };
  },
});

export const setRunBudget = defineAction<IndexSafety, [number]>({
  name: 'set-run-budget',
  enabled: (s: IndexSafety) => s.name !== null && s.tuning === null,
  sample: () => gen(fc.tuple(fc.constantFrom(1, 9, 10, 11, RUN_BUDGET))),
  act: (s: IndexSafety, milliseconds: number) => {
    s.deadlineMs = milliseconds;
  },
});

export const setWriteInterruption = defineAction({
  name: 'set-write-interruption',
  enabled: (s: IndexSafety) => s.name === MIXED,
  sample: () =>
    gen(fc.tuple(fc.integer({ min: 1, max: LAST_WRITE }), fc.boolean())),
  act: (s: IndexSafety, position: number, after: boolean) => {
    s.interruptAt = position;
    s.interruptAfter = after;
  },
});

async function reconcile(s: IndexSafety): Promise<void> {
  s.writes = [];
  s.error = null;
  s.plan = null;
  if (s.tuning !== null) predictTuning(s.tuning, s.clock.now());
  const run = s.parts.reconcileWith ?? reconcileIndexes;
  s.report = await run({
    leaseOwner: 'harness-reconciler',
    manifest: s.fixture.manifest,
    db: safetyPort(s),
    clock: s.clock,
    config: s.fixture.config,
    deadlineMs: s.deadlineMs,
  }).catch((error: unknown) => {
    if (!(error instanceof HarnessCrashError)) throw error;
    s.error = error.message;
    return null;
  });
}

export const runSafetyReconcile = defineAction({
  name: 'run-safety-reconcile',
  enabled: (s: IndexSafety) => s.name !== null,
  weight: 3,
  act: reconcile,
});

async function resume(s: IndexSafety): Promise<void> {
  s.db = s.db.fork(s.clock);
  s.faultConsumed = true;
  s.interruptAt = null;
  await reconcile(s);
}

export const resumeSafetyReconcile = defineAction({
  name: 'resume-safety-reconcile',
  enabled: (s: IndexSafety) =>
    s.report !== null || s.error !== null || s.plan !== null,
  act: resume,
});

export const runSafetyPlan = defineAction({
  name: 'run-safety-plan',
  enabled: (s: IndexSafety) => s.name !== null,
  act: async (s: IndexSafety) => {
    s.before = await safetySnapshot(s);
    s.writes = [];
    s.report = null;
    s.plan = await planIndexes({
      manifest: s.fixture.manifest,
      db: safetyPort(s),
      clock: s.clock,
      config: s.fixture.config,
    });
    s.planningChanged =
      s.writes.length !== 0 || (await safetySnapshot(s)) !== s.before;
  },
});

function whole(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

const ARGUMENTS: Readonly<Record<string, (value: unknown) => boolean>> = {
  'select-safety-fixture': (value) =>
    typeof value === 'string' && FIXTURES.includes(value),
  'select-build-fault': (value) =>
    typeof value === 'string' && FAULT_FIXTURES.includes(value),
  'set-run-budget': (value) =>
    whole(value, 1, Number.MAX_SAFE_INTEGER - DEFAULT_CONFIG.leaseMarginMs),
  daysPass: (value) => whole(value, 1, 40),
  declare: (value) =>
    Array.isArray(value) &&
    value.every(isLookup) &&
    new Set(value).size === value.length,
  use: isLookup,
};

function accepts({ action, args }: ScenarioStep): boolean {
  const [first, second] = args;
  if (action === setWriteInterruption.name)
    return (
      args.length === 2 &&
      whole(first, 1, LAST_WRITE) &&
      typeof second === 'boolean'
    );
  const valid = ARGUMENTS[action];
  return valid === undefined
    ? args.length === 0
    : args.length === 1 && valid(first);
}

const safetySystem = (parts: IndexParts) =>
  defineSystem<IndexSafety>({
    name: 'storage/index-safety',
    create: (session) => initial(session, parts),
    runtimes: [
      defineRuntime({
        default: true,
        name: 'virtual',
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: [
      selectSafetyFixture,
      selectBuildFault,
      ...TUNING_ACTIONS,
      setRunBudget,
      setWriteInterruption,
      runSafetyReconcile,
      resumeSafetyReconcile,
      runSafetyPlan,
    ],
  });

export const indexSafety = (
  id: string,
  parts: IndexParts = {}
): SystemDefinition<IndexSafety> => ({
  id,
  title: 'Index planning, ownership and recovery at persisted writes',
  domain: 'persistence',
  sources: ['platform/db/db-indexes-shared', 'platform/db/db-indexes-harness'],
  mechanisms: ['model-based', 'invariant', 'fault-injection'],
  simulation:
    'The production planner and reconciler run against a catalog in memory with controlled costs, usage and write outcomes. PostgreSQL statements and concurrent servers are exercised separately by storage/indexes.',
  system: safetySystem(parts),
  accepts,
  watchFaults: ({ sites }, step) =>
    step.action === runSafetyReconcile.name
      ? sites.watch(selectBuildFault.name, setWriteInterruption.name)
      : () => ({
          [selectBuildFault.name]: [],
          [setWriteInterruption.name]: [],
        }),
  faults: {
    'select-build-fault': {
      fault: 'persistence-failure',
      boundary: 'the first index build',
      level: 'harsh',
      contract:
        'A build may fail, time out or be interrupted before or after committing a valid or invalid index.',
    },
    'set-write-interruption': {
      fault: 'partial-completion',
      boundary: 'an index or retirement metadata write',
      level: 'harsh',
      contract:
        'A stop just before or after a write leaves the committed prefix for a fresh reconciler.',
    },
  },
  invariants: SAFETY_INVARIANTS,
  observe: async (s) => ({
    fixture: s.name,
    catalog: await safetySnapshot(s),
    report: s.report,
    desired: (s.plan ?? s.report?.plan)?.desired.length,
    writes: s.writes.length,
    remaining: s.report?.remaining.length,
    deferred: s.report?.deferred.length,
    failed: s.report?.failed.length,
    interrupted: s.error !== null,
    declared: s.tuning?.declared.length,
    age: s.clock.now() / SAFETY_DAY_MS,
    budget: s.deadlineMs,
  }),
  settle: async ({ surface: s }) => {
    s.deadlineMs = RUN_BUDGET;
    await resume(s);
    if (s.report?.remaining.length) await resume(s);
  },
  elapse: { minMs: SAFETY_DAY_MS, maxMs: 40 * SAFETY_DAY_MS },
  maxSteps: 24,
});

export const INDEX_SAFETY_TARGET = systemTarget(
  indexSafety('storage/index-safety')
);
