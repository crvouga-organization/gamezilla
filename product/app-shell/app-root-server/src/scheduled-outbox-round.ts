import { runOutboxDrainRound } from '@platform/outbox-shared/drain-round';
import { hasDueOutboxWork } from '@platform/outbox-shared/due-work';
import { ensureRecurringOutboxEvents } from '@platform/outbox-shared/recurring';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import {
  type ConflictBackoff,
  retryingConflicts,
} from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { UntoldNumbers } from '@platform/sync-engine-server/allocate-topic-push-seq';
import { tellUntoldNumbers } from '@platform/sync-engine-server/notify-channels';
import { createMonotonicCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import { LIVE_ONLINE_WINDOW_MS } from '@product/observatory-shared/live-reporting';
import { reconcileConfirmedChanges } from './change-reconciliation';
import { HistoryPruner } from './history-pruning';
import { isMissingTable } from './missing-table';
import {
  drainAndNotifyOutbox,
  getOutboxConsumerRegistry,
  prepareOutboxConsumers,
  requestOutboxRegistry,
} from './outbox-drain';
import { drainPubSub } from './outbox-drain-notify';
import { longestReadyAgeReporter } from './outbox-health';
import { backgroundOutboxRegistry } from './outbox-registry';
import {
  ROUND_DELIVERY_BATCH_SIZE,
  withRoundConnection,
} from './round-connection';
import type { ServerHosts } from './server-hosts';

type ScheduledRoundArgs = Omit<
  Parameters<typeof drainAndNotifyOutbox>[0],
  'eventIds' | 'causationIds' | 'eventTypes' | 'reconcileSinceMs' | 'maxPasses'
> & {
  readonly hosts?: ServerHosts;
  readonly pause: (ms: number) => Promise<void>;
  readonly openFreshSqlClient?: () => Promise<SqlClient>;
};

const SCHEDULED_DELIVERIES_PER_BATCH = 6;
const SCHEDULED_DELIVERIES_PER_DRAIN = 240;
const SCHEDULED_ROUND_BUDGET_MS = 40_000;
const SCHEDULED_LATER_SWEEPS_AT_MS = [15_000, 30_000] as const;

function drainPassLimit(limit: number): number {
  return Math.ceil(SCHEDULED_DELIVERIES_PER_DRAIN / Math.max(1, limit));
}

async function sweepQuietLiveSessions(
  db: SqlClient,
  nowMs: number
): Promise<void> {
  const nowIso = new Date(nowMs).toISOString();
  const cutoffIso = new Date(nowMs - LIVE_ONLINE_WINDOW_MS).toISOString();
  try {
    await db.run(
      sql`UPDATE population_live_sessions SET deleted_at = ${nowIso}, updated_at = ${nowIso}, frame = NULL WHERE deleted_at IS NULL AND heartbeat_at <= ${cutoffIso}`
    );
  } catch (error: unknown) {
    if (!isMissingTable(error)) throw error;
  }
}

function createPrioritizedDelivery(args: {
  readonly base: Omit<ScheduledRoundArgs, 'hosts' | 'pause'>;
  readonly registry: ReturnType<typeof getOutboxConsumerRegistry>;
  readonly nextCheckpoint: () => string;
  readonly reconcileSinceMs: number;
  readonly shouldYield: () => boolean;
  readonly reportReadyAge: (elapsedMs: number) => void;
  readonly limit: number;
}): () => Promise<number> {
  const foreground = requestOutboxRegistry(args.registry);
  const background = backgroundOutboxRegistry(args.registry);
  const deliverRegistry = (
    consumerRegistry: typeof args.registry,
    foregroundConsumerRegistry?: typeof args.registry
  ) =>
    consumerRegistry.all().length === 0
      ? Promise.resolve(0)
      : drainAndNotifyOutbox({
          ...args.base,
          nextCheckpoint: args.nextCheckpoint,
          consumerRegistry,
          ...(foregroundConsumerRegistry === undefined
            ? {}
            : { foregroundConsumerRegistry }),
          reconcileSinceMs: args.reconcileSinceMs,
          shouldYield: args.shouldYield,
          reportReadyAge: args.reportReadyAge,
          limit: args.limit,
          maxPasses: drainPassLimit(args.limit),
        });
  return async () => {
    const due = await hasDueOutboxWork({
      db: args.base.db,
      clock: args.base.clock,
      registry: args.registry,
      reconcileSinceMs: args.reconcileSinceMs,
    });
    if (!due) return 0;
    const urgent = await deliverRegistry(foreground);
    if (args.shouldYield()) return urgent;
    const deferred = await deliverRegistry(background, foreground);
    return urgent + deferred;
  };
}

function sweepOf(round: {
  readonly deliver: () => Promise<number>;
  readonly hosts: ServerHosts | undefined;
  readonly args: Omit<ScheduledRoundArgs, 'hosts' | 'pause'>;
}): (maintenance: boolean) => Promise<number> {
  const { deliver, hosts, args } = round;
  return async (maintenance) => {
    const processed = await deliver();
    if (maintenance) await reconcileConfirmedChanges(args);
    const operations =
      (await hosts?.operations
        .current()
        ?.runDue(args.db, args.objectStore, { maintenance })) ?? 0;
    const events = (await hosts?.externalEvents.current()?.drain(args.db)) ?? 0;
    const settled = operations + events > 0 ? await deliver() : 0;
    return processed + operations + events + settled;
  };
}

async function sweepThroughTheMinute(args: {
  readonly sweep: (maintenance: boolean) => Promise<number>;
  readonly history: HistoryPruner;
  readonly startedMs: number;
  readonly deadlineMs: number;
  readonly shouldYield: () => boolean;
  readonly pause: (ms: number) => Promise<void>;
  readonly now: () => number;
}): Promise<number> {
  let swept = await args.sweep(true);
  for (const atMs of SCHEDULED_LATER_SWEEPS_AT_MS) {
    await args.history.workUntil(args.startedMs + atMs);
    if (args.shouldYield()) break;
    const waitMs = args.startedMs + atMs - args.now();
    if (waitMs > 0) await args.pause(waitMs);
    if (args.shouldYield()) break;
    swept += await args.sweep(false);
  }
  await args.history.workUntil(args.deadlineMs);
  return swept;
}

export async function runScheduledOutboxRound(
  args: ScheduledRoundArgs
): Promise<number> {
  const untold = new UntoldNumbers();
  try {
    return await untold.during(() => runRound(args));
  } finally {
    await tellUntoldNumbers({
      untold,
      pubsub: drainPubSub(args),
      db: args.db,
      openFreshSqlClient: args.openFreshSqlClient,
    });
  }
}

export function runRoundOver(
  connections: Pick<
    Parameters<typeof withRoundConnection>[0],
    'open' | 'dbScope' | 'now'
  > & { readonly backoff: ConflictBackoff },
  args: Omit<
    ScheduledRoundArgs,
    'db' | 'pause' | 'openFreshSqlClient' | 'afterBatch' | 'limit'
  >
): Promise<number> {
  const { backoff, ...opening } = connections;
  return withRoundConnection(
    { ...opening, wait: backoff.wait },
    (connected, pause, afterBatch) => {
      const db = retryingConflicts(connected, backoff);
      return runScheduledOutboxRound({
        ...args,
        db,
        openFreshSqlClient: async () => {
          await connected.disconnect();
          return db;
        },
        pause,
        afterBatch,
        limit: ROUND_DELIVERY_BATCH_SIZE,
      });
    }
  );
}

async function runRound(roundArgs: ScheduledRoundArgs): Promise<number> {
  await prepareOutboxConsumers();
  const { hosts, pause, ...args } = roundArgs;
  const registry = args.consumerRegistry ?? getOutboxConsumerRegistry();
  const nextCheckpoint =
    args.nextCheckpoint ?? createMonotonicCheckpoint(args.clock.now).next;
  const startedMs = args.clock.now();
  const deadlineMs = startedMs + SCHEDULED_ROUND_BUDGET_MS;
  const shouldYield = (): boolean =>
    args.clock.now() >= deadlineMs || (args.shouldYield?.() ?? false);
  const limit = args.limit ?? SCHEDULED_DELIVERIES_PER_BATCH;
  const reportReadyAge = args.reportReadyAge ?? longestReadyAgeReporter();
  const round = await runOutboxDrainRound(
    { ...args, registry },
    async ({ reconcileSinceMs }) => {
      await syncOutboxSubscriptions(args.db, { clock: args.clock, registry });
      await ensureRecurringOutboxEvents(args.db, {
        clock: args.clock,
        registry,
      });
      await sweepQuietLiveSessions(args.db, args.clock.now());
      const deliver = createPrioritizedDelivery({
        base: args,
        registry,
        nextCheckpoint,
        reconcileSinceMs,
        shouldYield,
        reportReadyAge,
        limit,
      });
      const history = new HistoryPruner({
        db: args.db,
        clock: args.clock,
        reconcileSinceMs,
        shouldYield,
        objectStore: args.objectStore,
      });
      return sweepThroughTheMinute({
        sweep: sweepOf({ deliver, hosts, args }),
        history,
        startedMs,
        deadlineMs,
        shouldYield,
        pause,
        now: args.clock.now,
      });
    }
  );
  return round.ran ? round.value : 0;
}
