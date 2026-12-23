import {
  backgroundOutboxRegistry,
  requestOutboxRegistry,
} from '@libs/app-root-server-ts/outbox-registry';
import type { BackgroundWork } from '@libs/space-scenarios-harness-ts/background-work';
import type { Timers } from '@libs/space-scenarios-harness-ts/resting-timers';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { resolveRetryPolicy } from '@pkgs/outbox-shared-ts/define-consumer';
import type { DrainOutboxDeps } from '@pkgs/outbox-shared-ts/drain';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { runOutboxDrainRound } from '@pkgs/outbox-shared-ts/drain-round';
import { syncOutboxSubscriptions } from '@pkgs/outbox-shared-ts/subscriptions';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { forgiveOutage } from './outage';

type Leftover = {
  readonly event: string;
  readonly consumer: string;
  readonly tries: number;
  readonly due: string;
  readonly done: string | null;
};

export type OutboxRounds = {
  readonly lookAgain: () => void;
  readonly retries: () => Promise<number>;
  readonly leftovers: () => Promise<readonly Leftover[]>;
};

const MINUTE_MS = 60_000;
const SWEEPS_AT_MS = [0, 15_000, 30_000, MINUTE_MS];
const SWEEP_BATCH = 6;
const MOST_BATCHES = 60;
const MOST_LOOKS = 1_000_000;

function sweepAtOrAfter(ms: number): number {
  assert.nonNegativeInteger(ms, 'a sweep follows a moment');
  const minute = Math.floor(ms / MINUTE_MS) * MINUTE_MS;
  const later = SWEEPS_AT_MS.find((atMs) => minute + atMs >= ms);
  return minute + (later ?? MINUTE_MS);
}

async function nextDueMs({ db }: DrainOutboxDeps): Promise<number | null> {
  const rows = await db.query(sql<{ due: string | null }>`
    SELECT MIN(available_at) AS due FROM outbox_deliveries
     WHERE processed_at IS NULL AND deleted_at IS NULL`);
  const due = rows[0]?.due ?? null;
  return due === null ? null : new Date(due).getTime();
}

async function countRetries({ db }: DrainOutboxDeps): Promise<number> {
  const rows = await db.query(sql<{ count: number }>`
    SELECT COUNT(*) AS count FROM outbox_deliveries
     WHERE processed_at IS NULL AND deleted_at IS NULL AND attempts > 0`);
  return Number(rows[0]?.count ?? 0);
}

async function findLeftovers({
  db,
  clock,
  registry,
}: DrainOutboxDeps): Promise<readonly Leftover[]> {
  const longDue = clock.now() - MINUTE_MS;
  const rows = await db.query(sql<Leftover>`
    SELECT event_id AS event, consumer_id AS consumer, attempts AS tries,
           available_at AS due, processed_at AS done
      FROM outbox_deliveries
     WHERE deleted_at IS NULL
     ORDER BY available_at, id`);
  return rows.filter(({ consumer, tries, due, done }) => {
    const known = registry.get(consumer);
    if (known !== undefined && tries > resolveRetryPolicy(known).maxAttempts)
      return true;
    return done === null && (tries > 0 || new Date(due).getTime() <= longDue);
  });
}

async function sweep(deps: DrainOutboxDeps): Promise<void> {
  for (let batch = 0; batch < MOST_BATCHES; batch += 1) {
    const { processed } = await drainOutbox({ ...deps, limit: SWEEP_BATCH });
    if (processed === 0) return;
  }
}

async function runRound(deps: DrainOutboxDeps): Promise<void> {
  const { db, clock, registry } = deps;
  await runOutboxDrainRound(deps, async ({ reconcileSinceMs }) => {
    await syncOutboxSubscriptions(db, { clock, registry });
    for (const part of [
      requestOutboxRegistry(registry),
      backgroundOutboxRegistry(registry),
    ])
      await sweep({ ...deps, registry: part, reconcileSinceMs });
  });
}

type Watch = {
  isNews: boolean;
  isTime: boolean;
  wake: () => void;
};

function wakened(watch: Watch): Promise<void> {
  if (watch.isNews || watch.isTime) return Promise.resolve();
  return new Promise((resolve) => {
    watch.wake = resolve;
  });
}

async function keepRounds(
  deps: DrainOutboxDeps,
  timers: Timers,
  watch: Watch
): Promise<void> {
  const { clock } = deps;
  let sweptAtMs = 0;
  for (let look = 0; look < MOST_LOOKS; look += 1) {
    watch.isNews = false;
    const dueMs = await nextDueMs(deps);
    const nextAtMs =
      dueMs === null
        ? null
        : sweepAtOrAfter(Math.max(dueMs, clock.now(), sweptAtMs + 1));
    const timer =
      nextAtMs === null
        ? null
        : timers.setTimeout(() => {
            watch.isTime = true;
            watch.wake();
          }, nextAtMs - clock.now());
    await wakened(watch);
    timers.clearTimeout(timer);
    if (!watch.isTime) continue;
    watch.isTime = false;
    sweptAtMs = clock.now();
    await runRound(deps).catch(forgiveOutage);
  }
  throw new Error('the outbox never runs dry');
}

export function startOutboxRounds(args: {
  readonly deps: DrainOutboxDeps;
  readonly timers: Timers;
  readonly background: BackgroundWork;
}): OutboxRounds {
  const { deps, timers, background } = args;
  const watch: Watch = { isNews: false, isTime: false, wake: () => undefined };
  background.start(keepRounds(deps, timers, watch));
  return {
    lookAgain: () => {
      watch.isNews = true;
      watch.wake();
    },
    retries: () => countRetries(deps),
    leftovers: () => findLeftovers(deps),
  };
}
