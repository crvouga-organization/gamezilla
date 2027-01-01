import { present } from '@platform/assert-shared/present';
import type { createLogger } from '@platform/logger-shared/logger';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import sql from '@platform/sql-shared/sql';
import type { ClaimRow, PendingEventRow } from './delivery-claim';
import type { DrainOutboxDeps } from './drain';
import {
  type EarlyPassOnResult,
  type RememberedOutboxEvent,
  rememberedOutboxJournal,
} from './remembered-events';
import {
  parkPreparedFailure,
  parseEventPayload,
  rescheduleConflict,
} from './reschedule-conflict';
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
): Promise<EarlyPassOnResult | undefined> | undefined {
  return rememberedOutboxJournal()?.inflight.get(
    passOnKey(eventId, consumerId)
  );
}

export function rememberedPassOnPairs(): readonly (readonly [
  string,
  string,
])[] {
  const inflight = rememberedOutboxJournal()?.inflight;
  if (inflight === undefined || inflight.size === 0) return [];
  return [...inflight.keys()].flatMap((key) => {
    const sep = key.indexOf('\0');
    if (sep <= 0) return [];
    return [[key.slice(0, sep), key.slice(sep + 1)] as const];
  });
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

async function eligibleEvent(
  deps: Pick<DrainOutboxDeps, 'db' | 'clock'>,
  remembered: RememberedOutboxEvent,
  consumer: OutboxConsumerDef
): Promise<PendingEventRow | undefined> {
  const now = new Date(deps.clock.now()).toISOString();
  const [hit] = await deps.db.query(sql<{ readonly ok: number }>`
    SELECT 1 AS ok
      FROM outbox_events e
      LEFT JOIN outbox_deliveries d
        ON d.event_id = e.id AND d.consumer_id = ${consumer.id}
     WHERE e.id = ${remembered.id} AND e.type = ${remembered.type}
       AND e.payload = ${remembered.payloadJson}
       AND e.deleted_at IS NULL AND e.available_at <= ${now}
       AND d.processed_at IS NULL AND d.deleted_at IS NULL
       AND (d.id IS NULL OR d.available_at <= ${now})
       AND (d.claimed_until IS NULL OR d.claimed_until <= ${now})
  `);
  if (hit === undefined) return undefined;
  return {
    id: remembered.id,
    type: remembered.type,
    payload: remembered.payload,
    causation_id: remembered.causationId,
    available_at: new Date(remembered.availableAtMs).toISOString(),
  };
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
  const prepare = present(consumer.prepareAndBind, 'consumer.prepareAndBind');
  const done: Promise<EarlyPassOnResult | undefined> = (async () => {
    let started = false;
    let finish = (_success: boolean): void => undefined;
    try {
      const event = await eligibleEvent(deps, remembered, consumer);
      if (!event) return undefined;
      const parsed = parseEventPayload(event.payload);
      if (!parsed.ok || !consumer.on.validatePayload(parsed.payload))
        return undefined;
      finish =
        deps.measureDelivery?.({
          consumerId: consumer.id,
          attempt: 1,
          eligibleAtMs: remembered.availableAtMs,
        }) ?? (() => undefined);

      started = true;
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
        parsed.payload
      );
      finish(true);
      return { ok: true, event, runBound };
    } catch (error) {
      if (!started) return undefined;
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
    rememberedOutboxJournal()?.inflight.delete(
      passOnKey(args.claim.event_id, consumer.id)
    );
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
