import { createLogger } from '@platform/logger-shared/logger';
import { runOutboxDrainRound } from '@platform/outbox-shared/drain-round';
import { hasDueOutboxWork } from '@platform/outbox-shared/due-work';
import { pruneSettledOutbox } from '@platform/outbox-shared/prune-settled';
import { ensureRecurringOutboxEvents } from '@platform/outbox-shared/recurring';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { pruneObservabilityEvents } from '@platform/sync-engine-server/prune-observability-events';
import { createMonotonicCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import { LIVE_ONLINE_WINDOW_MS } from '@product/observatory-shared/live-reporting';
import { reconcileConfirmedChanges } from './change-reconciliation';
import {
  drainAndNotifyOutbox,
  getOutboxConsumerRegistry,
  prepareOutboxConsumers,
  requestOutboxRegistry,
} from './outbox-drain';
import { longestReadyAgeReporter } from './outbox-health';
import { backgroundOutboxRegistry } from './outbox-registry';
import type { ServerHosts } from './server-hosts';

type ScheduledRoundArgs = Omit<
  Parameters<typeof drainAndNotifyOutbox>[0],
  'eventIds' | 'causationIds' | 'eventTypes' | 'reconcileSinceMs' | 'maxPasses'
> & {
  readonly hosts?: ServerHosts;
  readonly pause: (ms: number) => Promise<void>;
};

const SCHEDULED_DELIVERIES_PER_BATCH = 6;
const SCHEDULED_DELIVERIES_PER_DRAIN = 240;
const SCHEDULED_ROUND_BUDGET_MS = 40_000;
const SCHEDULED_LATER_SWEEPS_AT_MS = [5_000, 10_000, 15_000, 20_000, 25_000, 30_000, 35_000] as const;
const MINUTE_MS = 60_000;
export const PRUNE_EVERY_MINUTES = 10;
const PRUNE_BATCH = 25;
const PRUNE_BATCHES_PER_ROUND = 200;

function drainPassLimit(limit: number): number {
  return Math.ceil(SCHEDULED_DELIVERIES_PER_DRAIN / Math.max(1, limit));
}

function isMissingTable(error: unknown): boolean {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '42P01'
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /no such table|does not exist/i.test(message);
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

export async function retirePlayerReports(db: SqlClient, nowMs: number) {
  const cutoff = new Date(nowMs - 7 * 86400000).toISOString();
  const expired = sql`friends_reports.created_at <= ${cutoff} AND (friends_reports.reviewed_at IS NULL OR friends_reports.reviewed_at <= ${cutoff})`;
  try {
    await db.run(sql`DELETE FROM friends_reports WHERE friends_reports.id IN
 (SELECT friends_reports.id FROM friends_reports WHERE ${expired} ORDER BY friends_reports.created_at,friends_reports.id LIMIT 200)
 AND ${expired}`);
  } catch (error: unknown) {
    if (!isMissingTable(error)) throw error;
  }
}

async function pruneInBatches(
  prune: (limit: number) => Promise<number>,
  shouldYield: () => boolean
): Promise<void> {
  for (let batch = 0; batch < PRUNE_BATCHES_PER_ROUND; batch++) {
    if (shouldYield() || (await prune(PRUNE_BATCH)) < PRUNE_BATCH) return;
  }
}

async function pruneExpiredHistory(
  { db, clock }: Pick<ScheduledRoundArgs, 'db' | 'clock'>,
  round: {
    readonly reconcileSinceMs: number;
    readonly shouldYield: () => boolean;
  }
): Promise<void> {
  const nowMs = clock.now();
  if (Math.floor(nowMs / MINUTE_MS) % PRUNE_EVERY_MINUTES !== 0) return;
  const reconciledMs = round.reconcileSinceMs;
  try {
    await retirePlayerReports(db, nowMs);
    await pruneInBatches(
      (limit) => pruneSettledOutbox(db, { nowMs, reconciledMs, limit }),
      round.shouldYield
    );
    await pruneInBatches(
      (limit) => pruneObservabilityEvents(db, { nowMs, limit }),
      round.shouldYield
    );
  } catch (error: unknown) {
    if (isMissingTable(error)) return;
    createLogger({ name: 'history-retention', now: clock.now }).error(
      'expired history could not be pruned',
      { error }
    );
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

export async function runScheduledOutboxRound(
  roundArgs: ScheduledRoundArgs
): Promise<number> {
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
      const sweep = async (maintenance: boolean): Promise<number> => {
        const processed = await deliver();
        if (maintenance) await reconcileConfirmedChanges(args);
        const operations =
          (await hosts?.operations
            .current()
            ?.runDue(args.db, args.objectStore, { maintenance })) ?? 0;
        const events =
          (await hosts?.externalEvents.current()?.drain(args.db)) ?? 0;
        const settled = operations + events > 0 ? await deliver() : 0;
        return processed + operations + events + settled;
      };
      let swept = await sweep(true);
      await pruneExpiredHistory(args, { reconcileSinceMs, shouldYield });
      for (const atMs of SCHEDULED_LATER_SWEEPS_AT_MS) {
        if (shouldYield()) break;
        const waitMs = startedMs + atMs - args.clock.now();
        if (waitMs > 0) await pause(waitMs);
        if (shouldYield()) break;
        swept += await sweep(false);
      }
      return swept;
    }
  );
  return round.ran ? round.value : 0;
}
