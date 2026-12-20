import { present } from '@pkgs/assert-root-shared-ts/present';
import type { createLogger } from '@pkgs/logger-shared-ts/logger';
import { isTransientConflict } from '@pkgs/sql-client-root-shared-ts/transient-conflict';
import type { ClaimRow, PendingEventRow } from './delivery-claim';
import type { DrainOutboxDeps } from './drain';
import {
  type EarlyPassOnResult,
  type RememberedOutboxEvent,
  rememberedOutboxJournal,
} from './remembered-events';
import { parkPreparedFailure, rescheduleConflict } from './reschedule-conflict';
import type {
  OutboxAfterCommit,
  OutboxConsumerDef,
  OutboxPreparedHandler,
} from './types';

type EarlyClaimArgs = {
  readonly deps: DrainOutboxDeps;
  readonly claim: ClaimRow;
  readonly log: ReturnType<typeof createLogger>;
  readonly notifyUserIds: Set<string>;
  readonly afterCommit: OutboxAfterCommit[];
};

type PassedOnCompletion = (
  args: EarlyClaimArgs,
  consumer: OutboxConsumerDef,
  prepared: {
    readonly event: PendingEventRow;
    readonly runBound: OutboxPreparedHandler;
  }
) => Promise<{ processed: number; exhausted: number }>;

function passOnKey(eventId: string, consumerId: string): string {
  return `${eventId}\0${consumerId}`;
}

export function rememberedPassOn(
  eventId: string,
  consumerId: string
): Promise<EarlyPassOnResult> | undefined {
  return rememberedOutboxJournal()?.inflight.get(
    passOnKey(eventId, consumerId)
  );
}

export function kickRememberedPassOns(
  deps: Pick<
    DrainOutboxDeps,
    | 'db'
    | 'clock'
    | 'createId'
    | 'registry'
    | 'objectStore'
    | 'measureDelivery'
    | 'eventIds'
  >
): void {
  const journal = rememberedOutboxJournal();
  if (journal === undefined || deps.eventIds?.length === 0) return;
  const allowed =
    deps.eventIds === undefined ? undefined : new Set(deps.eventIds);
  const now = deps.clock.now();
  for (const [eventId, remembered] of journal.events) {
    if (allowed !== undefined && !allowed.has(eventId)) continue;
    if (remembered.availableAtMs > now) continue;
    const consumers = deps.registry
      .consumersForType(remembered.type)
      .filter(
        (consumer) =>
          consumer.writesNothing === true &&
          consumer.delivery === undefined &&
          consumer.prepareAndBind !== undefined
      );
    if (consumers.length === 0) continue;
    journal.events.delete(eventId);
    for (const consumer of consumers)
      startRememberedPassOn(deps, remembered, consumer);
  }
}

function startRememberedPassOn(
  deps: Pick<
    DrainOutboxDeps,
    'db' | 'clock' | 'createId' | 'objectStore' | 'measureDelivery'
  >,
  remembered: RememberedOutboxEvent,
  consumer: OutboxConsumerDef
): void {
  const journal = rememberedOutboxJournal();
  if (journal === undefined) return;
  const key = passOnKey(remembered.id, consumer.id);
  if (journal.inflight.has(key)) return;
  const finish =
    deps.measureDelivery?.({
      consumerId: consumer.id,
      attempt: 1,
      eligibleAtMs: remembered.availableAtMs,
    }) ?? (() => undefined);
  const event: PendingEventRow = {
    id: remembered.id,
    type: remembered.type,
    payload: remembered.payload,
    causation_id: null,
    available_at: new Date(remembered.availableAtMs).toISOString(),
  };
  const prepare = present(consumer.prepareAndBind, 'consumer.prepareAndBind');
  const done: Promise<EarlyPassOnResult> = (async () => {
    try {
      const runBound = await prepare(
        {
          eventId: remembered.id,
          db: deps.db,
          clock: deps.clock,
          createId: deps.createId,
          ...(deps.objectStore === undefined
            ? {}
            : { objectStore: deps.objectStore }),
        },
        remembered.payload
      );
      finish(true);
      return { ok: true, event, runBound };
    } catch (error) {
      finish(false);
      return { ok: false, error };
    }
  })();
  journal.inflight.set(key, done);
}

export async function settleRememberedPassOns(): Promise<void> {
  const inflight = rememberedOutboxJournal()?.inflight;
  if (inflight === undefined || inflight.size === 0) return;
  await Promise.all(inflight.values());
}

export async function finishEarlyPassOn(
  args: EarlyClaimArgs,
  consumer: OutboxConsumerDef,
  early: EarlyPassOnResult,
  complete: PassedOnCompletion
): Promise<{ processed: number; exhausted: number }> {
  if (!early.ok) {
    if (isTransientConflict(early.error)) {
      await rescheduleConflict(args.deps, args.claim, early.error);
      args.notifyUserIds.clear();
      args.afterCommit.length = 0;
      return { processed: 0, exhausted: 0 };
    }
    const exhausted = await parkPreparedFailure({
      db: args.deps.db,
      clock: args.deps.clock,
      claim: args.claim,
      consumer,
      error:
        early.error instanceof Error
          ? early.error.message
          : String(early.error),
      log: args.log,
      permanent: false,
    });
    return { processed: 0, exhausted };
  }
  return complete(args, consumer, early);
}
