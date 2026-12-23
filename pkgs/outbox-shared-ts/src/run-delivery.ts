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
import { failDelivery, parseEventPayload } from './reschedule-conflict';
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

function runDelivery(args: DeliveryArgs): Promise<DeliveryResult> {
  return new Promise<DeliveryResult>((resolve) => {
    const { consumer, event } = args;
    const policy = resolveRetryPolicy(consumer);
    const parsed = parseEventPayload(event.payload);
    if (!parsed.ok) {
      resolve(
        parkUndeliverable(args, policy, {
          error: parsed.error,
          failure: 'payload is not valid JSON',
        })
      );
      return;
    }
    if (!consumer.on.validatePayload(parsed.payload)) {
      const failure = `invalid payload for ${event.type}`;
      resolve(parkUndeliverable(args, policy, { error: failure, failure }));
      return;
    }
    resolve(invokeConsumerHandler(args, policy, parsed.payload));
  });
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

async function invokeConsumerHandler(
  args: DeliveryArgs,
  policy: OutboxRetryPolicy,
  payload: unknown
): Promise<DeliveryResult> {
  const { tx, transaction, clock, claim, log } = args;
  const savepointState: { failed: boolean; error: unknown } = {
    failed: false,
    error: undefined,
  };
  const savepointFailed = (): boolean => savepointState.failed;
  const savepoint = transaction
    .run(raw(`SAVEPOINT ${DELIVERY_SAVEPOINT}`))
    .catch((error: unknown) => {
      savepointState.failed = true;
      savepointState.error = error;
    });
  try {
    const result = await runHandler(args, payload);
    if (savepointFailed()) throw savepointState.error;
    const marked = markDeliveryProcessed(tx, claim, clock);
    if (args.pipelineCommit === true) schedulePipelinedCommit(transaction);
    await Promise.all([savepoint, marked]);
    if (savepointFailed()) throw savepointState.error;
    return successfulDelivery(result);
  } catch (error: unknown) {
    await savepoint;
    if (savepointFailed()) throw savepointState.error;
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
