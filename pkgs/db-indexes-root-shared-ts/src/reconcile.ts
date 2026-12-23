import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { Config } from './config';
import { resolveConfig } from './config';
import { assertIsOwnedName, isOwnedName } from './naming';
import {
  isOwnedCoveredByValidIndex,
  planIndexes,
  usageChange,
  usageRow,
} from './plan';
import type {
  DbPort,
  IndexInfo,
  OwnedMeta,
  PlanAction,
  ReconcileReport,
  UsageInfo,
  WorkloadManifest,
} from './types';
import { asOwnedIndexName } from './types';

function assertActionOwned(action: PlanAction): void {
  assertIsOwnedName(action.name);
  assert.ok(
    isOwnedName(action.name),
    'executor: action must target owned name'
  );
  assert.ok(
    action.kind !== 'create' || action.definition !== null,
    'create action requires definition'
  );
}

type ExecState = {
  completed: PlanAction[];
  deferred: PlanAction[];
  remaining: PlanAction[];
  failed: { readonly action: PlanAction; readonly reason: string }[];
  notes: string[];
  builds: number;
};

function appendTail(
  remaining: PlanAction[],
  actions: readonly PlanAction[],
  from: number
): void {
  for (let j = from; j < actions.length; j++) {
    remaining.push(present(actions[j], 'actions[j]'));
  }
}

type Lease = {
  readonly owner: string;
  readonly renew: () => Promise<boolean>;
  readonly canUpdateMeta: () => Promise<boolean>;
};

const DAY_MS = 24 * 60 * 60 * 1000;

type UsageHolds = {
  readonly usage: UsageInfo[];
  readonly refreshed: ReadonlySet<string>;
};

async function refreshUsageHolds(
  writer: { readonly db: DbPort; readonly clock: Clock; readonly lease: Lease },
  notes: string[],
  desiredNames: ReadonlySet<string>
): Promise<UsageHolds> {
  const { db, clock, lease } = writer;
  const refreshed = new Set<string>();
  const metas = await db.readOwnedMeta();
  const usage = await db.readIndexUsage();
  const indexes = await db.introspectIndexes();
  for (const item of metas) {
    const m = present(item, 'metas[i]');
    if (m.deprecatedAt == null) continue;
    const ix = indexes.find((x) => x.name === m.name);
    if (!ix?.isValid || isOwnedCoveredByValidIndex(ix, indexes, desiredNames)) {
      continue;
    }
    if (await refreshIfUsed({ db, clock, lease, notes, meta: m, usage })) {
      refreshed.add(m.name);
    }
  }
  return { usage, refreshed };
}

async function refreshIfUsed(args: {
  readonly lease: Lease;
  readonly db: DbPort;
  readonly clock: Clock;
  readonly notes: string[];
  readonly meta: OwnedMeta;
  readonly usage: readonly UsageInfo[];
}): Promise<boolean> {
  const { meta } = args;
  const row = usageRow(args.usage, meta.name);
  const change = usageChange(meta, row);
  if (change === 'untracked') {
    args.notes.push(
      `USAGE_UNTRACKED: ${meta.name} kept; this database cannot tell whether usage counters were reset`
    );
    return false;
  }
  if (change === 'unchanged') return false;
  if (!(await args.lease.canUpdateMeta())) return false;
  const scans = row?.scans ?? 0;
  args.notes.push(
    `USAGE_SINCE_DEPRECATION: ${meta.name} scans ${String(meta.usageAtDeprecation)}→${String(scans)} (${change === 'used' ? 'used' : 'stats reset'}); window refreshed`
  );
  await args.db.writeOwnedMeta({
    ...meta,
    deprecatedAt: args.clock.now(),
    usageAtDeprecation: scans,
    usageEpoch: row?.epoch ?? null,
  });
  return true;
}

function sameDropTarget(
  ix: IndexInfo,
  expected: IndexInfo | undefined
): boolean {
  return (
    !!expected &&
    ix.isOwned &&
    !ix.isPrimary &&
    !ix.isUnique &&
    ix.table === expected.table &&
    ix.predicate === expected.predicate &&
    ix.isValid === expected.isValid &&
    JSON.stringify(ix.columns) === JSON.stringify(expected.columns) &&
    JSON.stringify(ix.include) === JSON.stringify(expected.include)
  );
}

async function dropStillSafe(args: {
  readonly lease: Lease;
  readonly db: DbPort;
  readonly clock: Clock;
  readonly config: Config;
  readonly notes: string[];
  readonly action: PlanAction;
  readonly desiredNames: ReadonlySet<string>;
}): Promise<boolean> {
  const indexes = await args.db.introspectIndexes();
  const name = args.action.name;
  const ix = indexes.find((x) => x.name === name);
  if (
    !ix ||
    args.desiredNames.has(name) ||
    !sameDropTarget(ix, args.action.expectedIndex)
  )
    return false;
  if (isOwnedCoveredByValidIndex(ix, indexes, args.desiredNames)) return true;
  const meta = (await args.db.readOwnedMeta()).find((m) => m.name === name);
  if (meta?.deprecatedAt == null) return false;
  const usage = await args.db.readIndexUsage();
  const refreshed = await refreshIfUsed({ ...args, meta, usage });
  if (refreshed || usageChange(meta, usageRow(usage, name)) !== 'unchanged')
    return false;
  const windowMs = args.config.deprecationWindowDays * DAY_MS;
  return args.clock.now() - meta.deprecatedAt >= windowMs;
}

function withoutStaleDrops(
  actions: readonly PlanAction[],
  refreshed: ReadonlySet<string>,
  notes: string[]
): PlanAction[] {
  const live: PlanAction[] = [];
  for (const item of actions) {
    const action = present(item, 'actions[i]');
    if (action.kind === 'drop' && refreshed.has(action.name)) {
      notes.push(`drop cancelled ${action.name}: used during retirement`);
      continue;
    }
    live.push(action);
  }
  return live;
}

async function applyMetaAction(args: {
  readonly db: DbPort;
  readonly clock: Clock;
  readonly action: PlanAction;
  readonly usage: readonly UsageInfo[];
  readonly state: ExecState;
}): Promise<boolean> {
  if (args.action.kind === 'deprecate') {
    const u = usageRow(args.usage, args.action.name);
    await args.db.writeOwnedMeta({
      name: asOwnedIndexName(args.action.name),
      deprecatedAt: args.clock.now(),
      usageAtDeprecation: u?.scans ?? 0,
      usageEpoch: u?.epoch ?? null,
      payload: JSON.stringify({ deprecatedAt: args.clock.now() }),
    });
    args.state.completed.push(args.action);
    return true;
  }
  if (args.action.kind === 'clear_deprecation') {
    await args.db.writeOwnedMeta({
      name: asOwnedIndexName(args.action.name),
      deprecatedAt: null,
      usageAtDeprecation: null,
      payload: '{}',
    });
    args.state.completed.push(args.action);
    return true;
  }
  return false;
}

async function applyExecuteResult(args: {
  readonly lease: Lease;
  readonly db: DbPort;
  readonly action: PlanAction;
  readonly result: Awaited<ReturnType<DbPort['execute']>>;
  readonly state: ExecState;
  readonly actions: readonly PlanAction[];
  readonly index: number;
}): Promise<'continue' | 'break'> {
  if (args.result.status === 'ok') {
    args.state.completed.push(args.action);
    if (
      args.action.kind === 'create' ||
      args.action.kind === 'repair_invalid'
    ) {
      args.state.builds += 1;
    }
    if (args.action.kind === 'drop' && (await args.lease.canUpdateMeta())) {
      await args.db.writeOwnedMeta({
        name: asOwnedIndexName(args.action.name),
        deprecatedAt: null,
        usageAtDeprecation: null,
        payload: '',
      });
    }
    return 'continue';
  }
  if (args.result.status === 'deferred') {
    args.state.deferred.push(args.action);
    args.state.notes.push(
      `deferred ${args.action.name}: ${args.result.reason ?? 'unknown'}`
    );
    return 'continue';
  }
  if (args.result.status === 'crashed') {
    args.state.remaining.push(args.action);
    appendTail(args.state.remaining, args.actions, args.index + 1);
    args.state.notes.push(`crashed on ${args.action.name}`);
    return 'break';
  }
  args.state.failed.push({
    action: args.action,
    reason: args.result.reason ?? 'failed',
  });
  return 'continue';
}

async function confirmDrop(
  args: {
    readonly lease: Lease;
    readonly db: DbPort;
    readonly clock: Clock;
    readonly config: Config;
    readonly state: ExecState;
    readonly desiredNames: ReadonlySet<string>;
  },
  action: PlanAction
): Promise<boolean> {
  const safe = await dropStillSafe({
    lease: args.lease,
    db: args.db,
    clock: args.clock,
    config: args.config,
    notes: args.state.notes,
    action,
    desiredNames: args.desiredNames,
  });
  if (!safe) {
    args.state.notes.push(
      `drop cancelled ${action.name}: no longer safe at execution`
    );
  }
  return safe;
}

async function stopBefore(
  args: {
    readonly db: DbPort;
    readonly clock: Clock;
    readonly config: Config;
    readonly deadline: number;
    readonly state: ExecState;
    readonly lease: Lease;
  },
  action: PlanAction
): Promise<string | null> {
  if (!(await args.lease.renew())) {
    return 'lease lost: another reconciler took over';
  }
  if (!(args.clock.now() + action.estimatedMs <= args.deadline)) {
    return 'deadline: stopped with remaining actions';
  }
  const isBuild = action.kind === 'create' || action.kind === 'repair_invalid';
  if (isBuild && args.state.builds >= args.config.maxBuildsPerRun) {
    return 'maxBuildsPerRun reached';
  }
  return null;
}

function repairIncomplete(state: ExecState, action: PlanAction): boolean {
  if (action.kind !== 'create') return false;
  const required = (prior: PlanAction) =>
    prior.kind === 'repair_invalid' && prior.name === action.name;
  return (
    state.deferred.some(required) ||
    state.failed.some((item) => required(item.action))
  );
}

async function runPlanActions(args: {
  readonly db: DbPort;
  readonly clock: Clock;
  readonly config: Config;
  readonly deadline: number;
  readonly actions: readonly PlanAction[];
  readonly usage: readonly UsageInfo[];
  readonly state: ExecState;
  readonly lease: Lease;
  readonly desiredNames: ReadonlySet<string>;
}): Promise<void> {
  for (let i = 0; i < args.actions.length; i++) {
    const action = present(args.actions[i], 'args.actions[i]');
    assertActionOwned(action);

    const safe = action.kind !== 'drop' || (await confirmDrop(args, action));
    const stop = await stopBefore(args, action);
    if (stop !== null) {
      appendTail(args.state.remaining, args.actions, i);
      args.state.notes.push(stop);
      return;
    }

    if (!safe) continue;
    if (repairIncomplete(args.state, action)) {
      args.state.remaining.push(action);
      args.state.notes.push(
        `create waiting for repair of ${String(action.name)}`
      );
      continue;
    }
    if (
      await applyMetaAction({
        db: args.db,
        clock: args.clock,
        action,
        usage: args.usage,
        state: args.state,
      })
    ) {
      continue;
    }

    const result = await args.db.execute(action, args.deadline);
    const next = await applyExecuteResult({
      lease: args.lease,
      db: args.db,
      action,
      result,
      state: args.state,
      actions: args.actions,
      index: i,
    });
    if (next === 'break') return;
  }
}

function createLease(
  args: {
    readonly db: DbPort;
    readonly clock: Clock;
    readonly leaseOwner: string;
  },
  config: Config,
  deadlineMs: number,
  deadline: number
): Lease {
  const ttlMs = deadlineMs + config.leaseMarginMs;
  assert.ok(
    Number.isSafeInteger(ttlMs) && ttlMs >= deadlineMs,
    'invalid lease duration'
  );
  let active = true;
  async function renew() {
    if (!active) return false;
    active = await args.db.holdReconcileLease(args.leaseOwner, ttlMs);
    return active;
  }
  return {
    owner: args.leaseOwner,
    renew,
    canUpdateMeta: async () =>
      (await renew()) && args.clock.now() + config.metaEstimatedMs <= deadline,
  };
}

export async function reconcileIndexes(args: {
  readonly manifest: WorkloadManifest;
  readonly db: DbPort;
  readonly clock: Clock;
  readonly config?: Partial<Config>;
  readonly deadlineMs?: number;
  readonly leaseOwner: string;
}): Promise<ReconcileReport> {
  const manifestArg: unknown = args.manifest;
  const dbArg: unknown = args.db;
  const clockArg: unknown = args.clock;
  assert.ok(manifestArg !== undefined, 'manifest required');
  assert.ok(dbArg !== undefined, 'db required');
  assert.ok(clockArg !== undefined, 'clock required');

  const config = resolveConfig(args.config);
  const start = args.clock.now();
  assert.ok(Number.isFinite(start), 'clock.now must be finite');
  const deadlineMs = args.deadlineMs ?? config.defaultDeadlineMs;
  assert.ok(
    Number.isSafeInteger(deadlineMs) && deadlineMs > 0,
    'deadlineMs must be a positive safe integer'
  );
  const deadline = start + deadlineMs;

  assert.ok(args.leaseOwner.length > 0, 'leaseOwner required');
  const lease = createLease(args, config, deadlineMs, deadline);
  const held = await lease.renew();
  try {
    const plan = await planIndexes({
      manifest: args.manifest,
      db: args.db,
      clock: args.clock,
      config,
    });
    if (!held) {
      return {
        plan,
        completed: [],
        deferred: [],
        remaining: [...plan.actions],
        failed: [],
        notes: ['lease held by another reconciler: nothing executed'],
        leaseHeldElsewhere: true,
      };
    }
    return await executePlan({ ...args, config, deadline, plan, lease });
  } finally {
    if (held) await args.db.releaseReconcileLease(lease.owner);
  }
}

async function executePlan(args: {
  readonly db: DbPort;
  readonly clock: Clock;
  readonly config: Config;
  readonly deadline: number;
  readonly plan: Awaited<ReturnType<typeof planIndexes>>;
  readonly lease: Lease;
}): Promise<ReconcileReport> {
  const { config, deadline, plan } = args;
  const state: ExecState = {
    completed: [],
    deferred: [],
    remaining: [],
    failed: [],
    notes: [],
    builds: 0,
  };

  const desiredNames = new Set<string>(plan.desired.map((c) => c.name));
  const { usage, refreshed } = await refreshUsageHolds(
    args,
    state.notes,
    desiredNames
  );
  await runPlanActions({
    db: args.db,
    clock: args.clock,
    config,
    deadline,
    actions: withoutStaleDrops(plan.actions, refreshed, state.notes),
    usage,
    state,
    lease: args.lease,
    desiredNames,
  });

  const end = args.clock.now();
  assert.ok(
    end <= deadline + config.createEstimatedMs,
    'executor exceeded deadline by more than one action'
  );

  return {
    plan,
    completed: state.completed,
    deferred: state.deferred,
    remaining: state.remaining,
    failed: state.failed,
    notes: state.notes,
    leaseHeldElsewhere: false,
  };
}
