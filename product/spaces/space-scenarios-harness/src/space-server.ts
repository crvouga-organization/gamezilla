import { setDefaultLogLevel } from '@platform/logger-shared/logger';
import { withOutboxCausation } from '@platform/outbox-shared/causation';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { DrainOutboxDeps } from '@platform/outbox-shared/drain';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { runOutboxDrainRound } from '@platform/outbox-shared/drain-round';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import sql from '@platform/sql-shared/sql';
import type {
  MutationCtx,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { BackgroundWork } from '@platform/test-runtime-shared/background-work';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Timers } from '@platform/test-runtime-shared/resting-timers';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { identityFor } from '@product/permissions-shared/people';
import { pauseOf } from './room-calls';
import type { SpaceDatabase } from './space-database';
import { phoneOf } from './space-people';
import type { Deed, SpaceRecord } from './space-record';

export type SavedChange = {
  readonly person: string;
  readonly deed: Deed;
  readonly run: (ctx: MutationCtx) => Promise<unknown>;
};

export type SpaceServer = {
  readonly save: (
    by: string,
    changes: readonly SavedChange[]
  ) => Promise<string>;
  readonly stopAfterSaving: (at?: number) => void;
  readonly calm: () => void;
  readonly willStop: () => boolean;
  readonly startRounds: (firstInMs: number) => void;
};

const MINUTE_MS = 60_000;
const SWEEPS_AT_MS = [0, 15_000, 30_000];
const ROUND_ENDS_AFTER_MS = 40_000;
const ROUND_BATCH = 6;
const ROUND_PASSES = 40;

type ServerArgs = {
  readonly session: Session;
  readonly faults: FaultRecorder;
  readonly timers: Timers;
  readonly db: SpaceDatabase;
  readonly registry: OutboxConsumerRegistry;
  readonly record: SpaceRecord;
  readonly background: BackgroundWork;
};

function environmentOf({ ports }: Session, person: string): MutationEnv {
  const now = (): Date => new Date(ports.clock.now());
  return {
    ...identityFor('account without a subscription'),
    actorId: person,
    accountId: person,
    deviceId: phoneOf(person),
    now,
    serverNow: now,
    createId: ports.createId,
  };
}

async function commit(
  { session, db, registry, record }: ServerArgs,
  save: string,
  by: string,
  changes: readonly SavedChange[]
): Promise<boolean> {
  try {
    await db.transaction(async (raw) => {
      const env = environmentOf(session, by);
      const tx = withOutboxCausation(
        wrapMutationDb(raw, env).tx,
        save,
        registry
      );
      for (const { run } of changes) await run({ tx, env });
      for (const { person, deed } of changes) record.note(save, person, deed);
    });
    return true;
  } catch (error) {
    if (error instanceof MutationError) return false;
    throw error;
  }
}

async function deliverOwn(deps: DrainOutboxDeps, save: string): Promise<void> {
  const events = await deps.db.query(
    sql<{
      id: string;
    }>`SELECT id FROM outbox_events WHERE causation_id = ${save}`
  );
  if (events.length === 0) return;
  await drainOutbox({ ...deps, eventIds: events.map(({ id }) => id) });
}

async function sweep(deps: DrainOutboxDeps): Promise<void> {
  for (let pass = 0; pass < ROUND_PASSES; pass += 1) {
    const { processed } = await drainOutbox({ ...deps, limit: ROUND_BATCH });
    if (processed === 0) return;
  }
}

function roundOf(
  deps: DrainOutboxDeps,
  pause: (ms: number) => Promise<void>
): () => Promise<unknown> {
  const { db, clock, registry } = deps;
  return () => {
    const startedMs = clock.now();
    const shouldYield = (): boolean =>
      clock.now() >= startedMs + ROUND_ENDS_AFTER_MS;
    return runOutboxDrainRound(deps, async ({ reconcileSinceMs }) => {
      await syncOutboxSubscriptions(db, { clock, registry });
      for (const atMs of SWEEPS_AT_MS) {
        const waitMs = startedMs + atMs - clock.now();
        if (waitMs > 0) await pause(waitMs);
        await sweep({ ...deps, reconcileSinceMs, shouldYield });
      }
    });
  };
}

export function createSpaceServer(args: ServerArgs): SpaceServer {
  setDefaultLogLevel('silent');
  const { session, timers, db, registry, background } = args;
  const { clock, createId } = session.ports;
  const deps: DrainOutboxDeps = { db, clock, createId, registry };
  const state = { saves: 0 };
  const stops = createFaultSlot<true>(args.faults);
  const stop = {
    action: 'workerStopsAfterSaving',
    phase: 'after-commit',
  } as const;
  const saveAndDeliver = async (
    save: string,
    committing: Promise<boolean>
  ): Promise<void> => {
    if (!(await committing)) return;
    if (!stops.pending()) stops.offer('committed', [stop]);
    const consumed = stops.take();
    if (consumed) consumed.fire();
    else await deliverOwn(deps, save);
  };
  return {
    save: async (by, changes) => {
      state.saves += 1;
      const save = `save-${String(state.saves)}`;
      await withRememberedOutboxEvents(async () => {
        const committing = commit(args, save, by, changes);
        background.start(saveAndDeliver(save, committing));
        await committing;
      });
      return save;
    },
    stopAfterSaving: (at) => stops.expect(true, stop, at),
    calm: stops.calm,
    willStop: () => stops.pending() !== null,
    startRounds: (firstInMs) => {
      const round = roundOf(deps, pauseOf(timers));
      const first = timers.setTimeout(() => {
        background.start(round());
        const later = timers.setInterval(
          () => background.start(round()),
          MINUTE_MS
        );
        session.onDispose(() => timers.clearInterval(later));
      }, firstInMs);
      session.onDispose(() => timers.clearTimeout(first));
    },
  };
}
