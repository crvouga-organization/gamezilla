import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { createLogger } from '@pkgs/logger-shared-ts/logger';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import {
  type SqlTx,
  schedulePipelinedCommit,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { isTransientConflict } from '@pkgs/sql-client-root-shared-ts/transient-conflict';
import { raw } from '@pkgs/sql-root-shared-ts/sql';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { withOutboxCausation } from './causation';
import {
  type OutboxConsumerRegistry,
  resolveRetryPolicy,
} from './define-consumer';
import {
  type ClaimRow,
  markDeliveryProcessed,
  type PendingEventRow,
} from './delivery-claim';
import {
  failDelivery,
  loadOutboxEvent,
  parseEventPayload,
} from './reschedule-conflict';
import type {
  OutboxAfterCommit,
  OutboxConsumerDef,
  OutboxPreparedHandler,
  OutboxRetryPolicy,
} from './types';

export type DeliveryInfo = {
  readonly consumerId: string;
  readonly eventType: string;
  readonly eventId: string;
  readonly attempt: number;
  readonly dueAtMs: number | null;
};

export type ObserveDelivery = (
  info: DeliveryInfo,
  run: () => Promise<DeliveryResult>
) => Promise<DeliveryResult>;

export function deliveryInfo(
  consumer: OutboxConsumerDef,
  event: PendingEventRow,
  claim: ClaimRow
): DeliveryInfo {
  return {
    consumerId: consumer.id,
    eventType: event.type,
    eventId: claim.event_id,
    attempt: claim.attempts + 1,
    dueAtMs:
      event.available_at === null
        ? null
        : new Date(event.available_at).getTime(),
  };
}

export function observeDelivery(
  args: DeliveryArgs,
  observe: ObserveDelivery | undefined
): Promise<DeliveryResult> {
  const run = () => runDelivery(args);
  if (observe === undefined) return run();
  return observe(deliveryInfo(args.consumer, args.event, args.claim), run);
}

export type DeliveryResult = {
  readonly ok: boolean;
  readonly parked: boolean;
  readonly notifyUserIds: readonly string[];
  readonly afterCommit?: OutboxAfterCommit;
  readonly failure?: string;
};

export type DeliveryArgs = {
  readonly tx: SqlTx;
  readonly transaction: SqlTx;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly objectStore?: ObjectStore;
  readonly consumer: OutboxConsumerDef;
  readonly event: PendingEventRow;
  readonly claim: ClaimRow;
  readonly log: ReturnType<typeof createLogger>;
  readonly pipelineCommit?: boolean;
  readonly preparedHandler?: OutboxPreparedHandler;
  readonly useSavepoint?: boolean;
  readonly onHandlerFailure?: (failure: {
    readonly error: string;
    readonly policy: OutboxRetryPolicy;
  }) => void;
};

const DELIVERY_SAVEPOINT = 'outbox_delivery';

export function sideBySide(
  registry: OutboxConsumerRegistry,
  claims: readonly ClaimRow[]
): readonly (readonly ClaimRow[])[] {
  const writesNothing = (claim: ClaimRow) =>
    registry.get(claim.consumer_id)?.writesNothing === true;
  const groups: ClaimRow[][] = [];
  for (const claim of claims) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    if (
      previous?.event_id === claim.event_id &&
      writesNothing(previous) &&
      writesNothing(claim)
    )
      group?.push(claim);
    else groups.push([claim]);
  }
  return groups;
}

async function runDelivery(args: DeliveryArgs): Promise<DeliveryResult> {
  const { consumer, event } = args;
  const policy = resolveRetryPolicy(consumer);
  const parsed = parseEventPayload(event.payload);
  if (!parsed.ok) {
    return parkUndeliverable(args, policy, {
      error: parsed.error,
      failure: 'payload is not valid JSON',
    });
  }
  if (!consumer.on.validatePayload(parsed.payload)) {
    const failure = `invalid payload for ${event.type}`;
    return parkUndeliverable(args, policy, { error: failure, failure });
  }
  return invokeConsumerHandler(args, policy, parsed.payload);
}

async function parkUndeliverable(
  args: DeliveryArgs,
  policy: OutboxRetryPolicy,
  reason: { readonly error: string; readonly failure: string }
): Promise<DeliveryResult> {
  return {
    ok: false,
    parked: await failDelivery({
      tx: args.tx,
      clock: args.clock,
      claim: args.claim,
      policy,
      error: reason.error,
      log: args.log,
      permanent: true,
    }),
    notifyUserIds: [],
    failure: reason.failure,
  };
}

async function runHandler(args: DeliveryArgs, payload: unknown) {
  const { tx, clock, createId, consumer, event, objectStore, preparedHandler } =
    args;
  const consumerCtx = {
    eventId: event.id,
    tx: withOutboxCausation(tx, event.causation_id),
    clock,
    createId,
    ...(objectStore === undefined ? {} : { objectStore }),
  };
  return preparedHandler !== undefined
    ? preparedHandler(consumerCtx)
    : consumer.handler(consumerCtx, payload);
}

function successfulDelivery(
  result: Awaited<ReturnType<typeof runHandler>>
): DeliveryResult {
  return {
    ok: true,
    parked: false,
    notifyUserIds: result?.notifyUserIds ?? [],
    ...(result?.afterCommit === undefined
      ? {}
      : { afterCommit: result.afterCommit }),
  };
}

async function invokeWithoutSavepoint(
  args: DeliveryArgs,
  policy: OutboxRetryPolicy,
  payload: unknown
): Promise<DeliveryResult> {
  const { tx, transaction, clock, claim } = args;
  try {
    const result = await runHandler(args, payload);
    const marked = markDeliveryProcessed(tx, claim, clock);
    if (args.pipelineCommit === true) {
      if (!schedulePipelinedCommit(tx)) schedulePipelinedCommit(transaction);
    }
    await marked;
    return successfulDelivery(result);
  } catch (error: unknown) {
    if (isTransientConflict(error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    const parked = claim.attempts + 1 >= policy.maxAttempts;
    args.onHandlerFailure?.({ error: message, policy });
    return { ok: false, parked, notifyUserIds: [], failure: message };
  }
}

export class OutboxDeliveryRollback extends Error {
  constructor(
    readonly failure: {
      readonly error: string;
      readonly policy: OutboxRetryPolicy;
    }
  ) {
    assert.ok(failure.error.length > 0, 'outbox delivery rollback error');
    super(failure.error);
    this.name = 'OutboxDeliveryRollback';
  }
}

export type ProcessClaimsArgs = {
  readonly deps: {
    readonly clock: Clock;
    readonly createId: CreateId;
    readonly registry: OutboxConsumerRegistry;
    readonly objectStore?: ObjectStore;
    readonly observeDelivery?: ObserveDelivery;
    readonly wrapConsumerTx?: (tx: SqlTx, consumer: OutboxConsumerDef) => SqlTx;
  };
  readonly tx: SqlTx;
  readonly claims: readonly ClaimRow[];
  readonly log: ReturnType<typeof createLogger>;
  readonly notifyUserIds: Set<string>;
  readonly afterCommit: OutboxAfterCommit[];
  readonly preparedHandler?: OutboxPreparedHandler;
  readonly preloadedEvent?: PendingEventRow;
  readonly preloadedMissingEventId?: string;
  readonly useSavepoint?: boolean;
  readonly onHandlerFailure?: (failure: {
    readonly error: string;
    readonly policy: OutboxRetryPolicy;
  }) => void;
};

type ClaimOutcome = {
  readonly processed: number;
  readonly exhausted: number;
  readonly notifyUserIds: readonly string[];
  readonly afterCommit?: OutboxAfterCommit;
};

function buildDeliveryContext(input: {
  readonly args: ProcessClaimsArgs;
  readonly consumer: OutboxConsumerDef;
  readonly event: PendingEventRow;
  readonly claim: ClaimRow;
  readonly pipelineCommit: boolean;
}) {
  const { args, consumer, event, claim, pipelineCommit } = input;
  const { deps, tx, log, preparedHandler } = args;
  const wrappedTx =
    deps.wrapConsumerTx === undefined ? tx : deps.wrapConsumerTx(tx, consumer);
  return {
    tx: wrappedTx,
    transaction: tx,
    clock: deps.clock,
    createId: deps.createId,
    ...(deps.objectStore === undefined
      ? {}
      : { objectStore: deps.objectStore }),
    consumer,
    event,
    claim,
    log,
    ...(pipelineCommit ? { pipelineCommit: true } : {}),
    ...(preparedHandler === undefined ? {} : { preparedHandler }),
    ...(args.useSavepoint === undefined
      ? {}
      : { useSavepoint: args.useSavepoint }),
    ...(args.onHandlerFailure === undefined
      ? {}
      : { onHandlerFailure: args.onHandlerFailure }),
  };
}

async function processSingleClaim(
  args: ProcessClaimsArgs,
  claim: ClaimRow,
  pipelineCommit: boolean
): Promise<ClaimOutcome> {
  const { deps, tx, log } = args;
  const consumer = deps.registry.get(claim.consumer_id);
  if (consumer === undefined) {
    log.warn('missing consumer for delivery', {
      consumerId: claim.consumer_id,
      eventId: claim.event_id,
    });
    return { processed: 0, exhausted: 0, notifyUserIds: [] };
  }
  const event =
    args.preloadedEvent?.id === claim.event_id
      ? args.preloadedEvent
      : args.preloadedMissingEventId === claim.event_id
        ? null
        : await loadOutboxEvent(tx, claim.event_id);
  if (event === null) {
    await markDeliveryProcessed(tx, claim, deps.clock);
    return { processed: 1, exhausted: 0, notifyUserIds: [] };
  }
  const result = await observeDelivery(
    buildDeliveryContext({ args, consumer, event, claim, pipelineCommit }),
    deps.observeDelivery
  );
  if (result.ok) {
    return {
      processed: 1,
      exhausted: 0,
      notifyUserIds: result.notifyUserIds,
      ...(result.afterCommit === undefined
        ? {}
        : { afterCommit: result.afterCommit }),
    };
  }
  return { processed: 0, exhausted: result.parked ? 1 : 0, notifyUserIds: [] };
}

export async function processClaims(
  args: ProcessClaimsArgs
): Promise<{ processed: number; exhausted: number }> {
  let count = 0;
  let exhausted = 0;
  const lastIndex = args.claims.length - 1;
  for (const [index, claim] of args.claims.entries()) {
    const outcome = await processSingleClaim(args, claim, index === lastIndex);
    count += outcome.processed;
    exhausted += outcome.exhausted;
    for (const id of outcome.notifyUserIds) {
      if (id.length > 0) args.notifyUserIds.add(id);
    }
    if (outcome.afterCommit !== undefined) {
      args.afterCommit.push(outcome.afterCommit);
    }
  }
  return { processed: count, exhausted };
}

async function invokeConsumerHandler(
  args: DeliveryArgs,
  policy: OutboxRetryPolicy,
  payload: unknown
): Promise<DeliveryResult> {
  if (args.useSavepoint === false) {
    return invokeWithoutSavepoint(args, policy, payload);
  }
  const { tx, transaction, clock, claim, log } = args;
  let savepointFailed = false;
  let savepointError: unknown;
  const savepoint = transaction
    .run(raw(`SAVEPOINT ${DELIVERY_SAVEPOINT}`))
    .catch((error: unknown) => {
      savepointFailed = true;
      savepointError = error;
    });
  try {
    const result = await runHandler(args, payload);
    if (savepointFailed) throw savepointError;
    const marked = markDeliveryProcessed(tx, claim, clock);
    if (args.pipelineCommit === true) {
      if (!schedulePipelinedCommit(tx)) schedulePipelinedCommit(transaction);
    }
    await Promise.all([savepoint, marked]);
    if (savepointFailed) throw savepointError;
    return successfulDelivery(result);
  } catch (error: unknown) {
    await savepoint;
    if (savepointFailed) throw savepointError;
    if (isTransientConflict(error)) throw error;
    await transaction.run(raw(`ROLLBACK TO SAVEPOINT ${DELIVERY_SAVEPOINT}`));
    const message = error instanceof Error ? error.message : String(error);
    const parked = await failDelivery({
      tx,
      clock,
      claim,
      policy,
      error: message,
      log,
      permanent: false,
    });
    return { ok: false, parked, notifyUserIds: [], failure: message };
  }
}
