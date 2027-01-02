import { present } from '@platform/assert-shared/present';
import type { Clock } from '@platform/clock-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { OutboxConsumerRegistry } from './define-consumer';
import {
  type ClaimRow,
  completeHeldClaim,
  type PendingEventRow,
  releaseLeases,
} from './delivery-claim';
import { materializeClaims } from './ensure-deliveries';
import {
  finishEarlyPassOn,
  kickRememberedPassOns,
  rememberedPassOn,
  settleRememberedPassOns,
} from './remembered-pass-on';
import {
  dispatchPostCommitObservers,
  failDelivery,
  lockAndLoadClaim,
  prepareClaimOutsideTx,
  rescheduleConflict,
  runPostCommitObservers,
} from './reschedule-conflict';
import {
  type BeforeDelivered,
  type DeliveryInfo,
  type DeliveryResult,
  deliveryInfo,
  type ObserveDelivery,
  OutboxDeliveryRollback,
  type ProcessClaimsArgs,
  processClaims,
  sideBySide,
} from './run-delivery';
import type {
  OutboxAfterCommit,
  OutboxConsumerDef,
  OutboxPreparedHandler,
  OutboxRetryPolicy,
} from './types';

export type ObserveOutboxPhase = <T>(
  phase: 'outbox-materialize' | 'outbox-claim' | 'outbox-commit',
  run: () => Promise<T>
) => Promise<T>;

export type DrainOutboxDeps = {
  readonly db: SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly registry: OutboxConsumerRegistry;
  readonly limit?: number;
  readonly shouldYield?: () => boolean;
  readonly eventIds?: readonly string[];
  readonly causationIds?: readonly string[];
  readonly reconcileSinceMs?: number;
  readonly observeDelivery?: ObserveDelivery;
  readonly beforeDelivered?: BeforeDelivered;
  readonly observePhase?: ObserveOutboxPhase;
  readonly measureDelivery?: (info: {
    readonly consumerId: string;
    readonly attempt: number;
    readonly eligibleAtMs: number;
  }) => (success: boolean) => void;
  readonly observeOldestReady?: (eligibleAtMs: number | null) => void;
  readonly observeClaimed?: (eligibleAtMs: readonly number[]) => void;
  readonly afterDelivery?: (result: DrainOutboxResult) => Promise<void>;
  readonly scheduleAfterCommit?: (run: () => Promise<void>) => void;
  readonly wrapConsumerTx?: (tx: SqlTx, consumer: OutboxConsumerDef) => SqlTx;
  readonly onLeaseReleaseFailed?: (claims: readonly ClaimRow[]) => void;
  readonly objectStore?: ObjectStore;
};

export type DrainOutboxResult = {
  readonly processed: number;
  readonly exhausted: number;
  readonly notifyUserIds: readonly string[];
  readonly drainedWholeBatch?: boolean;
};

async function claimDeliveries(
  deps: DrainOutboxDeps,
  observe: ObserveOutboxPhase
) {
  if (
    deps.causationIds?.length === 0 ||
    deps.eventIds?.length === 0 ||
    deps.registry.all().length === 0 ||
    deps.shouldYield?.()
  )
    return undefined;
  const limit = deps.limit ?? 50;
  if (
    deps.eventIds !== undefined &&
    deps.causationIds === undefined &&
    deps.shouldYield === undefined &&
    deps.eventIds.length * deps.registry.all().length <= limit
  )
    kickRememberedPassOns(deps);
  return materializeClaims(deps, observe, limit);
}

function reportClaims(deps: DrainOutboxDeps, claims: readonly ClaimRow[]) {
  deps.observeOldestReady?.(
    claims.length === 0
      ? null
      : new Date(present(claims[0], 'claims[0]').available_at).getTime()
  );
  if (claims.length > 0)
    deps.observeClaimed?.(
      claims.map((claim) => new Date(claim.available_at).getTime())
    );
}

type PassTally = { processed: number; exhausted: number; delivered: number };

async function deliverGroups(args: {
  readonly deps: DrainOutboxDeps;
  readonly groups: readonly (readonly ClaimRow[])[];
  readonly claims: readonly ClaimRow[];
  readonly log: ReturnType<typeof createLogger>;
  readonly observe: ObserveOutboxPhase;
  readonly notifyUserIds: Set<string>;
  readonly tally: PassTally;
}): Promise<void> {
  const { deps, tally } = args;
  for (const together of args.groups) {
    if (tally.delivered > 0 && deps.shouldYield?.()) {
      await releaseLeases(deps.db, args.claims.slice(tally.delivered));
      return;
    }
    const settled = await Promise.allSettled(
      together.map((claim) =>
        deliverClaim({
          deps,
          claim,
          log: args.log,
          observe: args.observe,
          notifyUserIds: args.notifyUserIds,
        })
      )
    );
    for (const delivery of settled) {
      const outcome = deliveryOutcome(delivery);
      tally.processed += outcome.processed;
      tally.exhausted += outcome.exhausted;
    }
    tally.delivered += together.length;
  }
}

function drainedWholeBatch(
  deps: DrainOutboxDeps,
  batch: readonly ClaimRow[] | undefined,
  claimed: number,
  tally: PassTally
): boolean {
  return (
    batch !== undefined &&
    batch.length < (deps.limit ?? 50) &&
    tally.delivered === claimed &&
    tally.processed === claimed &&
    tally.exhausted === 0
  );
}

export async function drainOutboxPass(
  deps: DrainOutboxDeps
): Promise<DrainOutboxResult> {
  const observe: ObserveOutboxPhase =
    deps.observePhase ?? ((_phase, run) => run());
  const log = createLogger({
    name: 'outbox-drain',
    now: deps.clock.now,
  });
  const notifyUserIds = new Set<string>();
  const tally: PassTally = { processed: 0, exhausted: 0, delivered: 0 };
  const batch = await claimDeliveries(deps, observe);
  const groups = sideBySide(deps.registry, batch ?? []);
  const claims = groups.flat();
  try {
    if (batch !== undefined) reportClaims(deps, batch);
    await deliverGroups({
      deps,
      groups,
      claims,
      log,
      observe,
      notifyUserIds,
      tally,
    });
  } catch (error) {
    const unreleased = claims.slice(tally.delivered);
    await releaseLeases(deps.db, unreleased).catch(() => {
      if (unreleased.length > 0) deps.onLeaseReleaseFailed?.(unreleased);
    });
    throw error;
  }
  return {
    processed: tally.processed,
    exhausted: tally.exhausted,
    notifyUserIds: [...notifyUserIds].sort(),
    ...(drainedWholeBatch(deps, batch, claims.length, tally)
      ? { drainedWholeBatch: true }
      : {}),
  };
}

export async function drainOutbox(
  deps: DrainOutboxDeps
): Promise<DrainOutboxResult> {
  try {
    return await drainOutboxPass(deps);
  } finally {
    await settleRememberedPassOns();
  }
}

function deliveryOutcome<T>(delivery: PromiseSettledResult<T>): T {
  if (delivery.status === 'rejected') throw delivery.reason;
  return delivery.value;
}

async function finishCommittedClaim(args: {
  readonly deps: DrainOutboxDeps;
  readonly claim: ClaimRow;
  readonly log: ReturnType<typeof createLogger>;
  readonly committed: { processed: number; exhausted: number };
  readonly deliveryUsers: Set<string>;
  readonly notifyUserIds: Set<string>;
  readonly afterCommit: OutboxAfterCommit[];
}): Promise<void> {
  for (const id of args.deliveryUsers) args.notifyUserIds.add(id);
  try {
    await args.deps.afterDelivery?.({
      ...args.committed,
      notifyUserIds: [...args.deliveryUsers].sort(),
    });
  } finally {
    await dispatchPostCommitObservers({
      observers: args.afterCommit,
      db: args.deps.db,
      log: args.log,
      consumerId: args.claim.consumer_id,
      schedule: args.deps.scheduleAfterCommit,
    });
  }
}

async function deliverClaim(args: {
  readonly deps: DrainOutboxDeps;
  readonly claim: ClaimRow;
  readonly log: ReturnType<typeof createLogger>;
  readonly observe: ObserveOutboxPhase;
  readonly notifyUserIds: Set<string>;
}): Promise<{ processed: number; exhausted: number }> {
  const { deps, claim, log, observe, notifyUserIds } = args;
  const deliveryUsers = new Set<string>();
  const afterCommit: OutboxAfterCommit[] = [];
  let committed: Awaited<ReturnType<typeof commitClaim>> | undefined;
  try {
    return await observe('outbox-commit', async () => {
      committed = await commitClaim({
        deps,
        claim,
        log,
        notifyUserIds: deliveryUsers,
        afterCommit,
      });
      return committed;
    });
  } finally {
    if (committed !== undefined) {
      await finishCommittedClaim({
        deps,
        claim,
        log,
        committed,
        deliveryUsers,
        notifyUserIds,
        afterCommit,
      });
    }
  }
}

type ClaimCommitArgs = {
  readonly deps: DrainOutboxDeps;
  readonly claim: ClaimRow;
  readonly log: ReturnType<typeof createLogger>;
  readonly notifyUserIds: Set<string>;
  readonly afterCommit: OutboxAfterCommit[];
};

function startDeliveryTimer(
  deps: DrainOutboxDeps,
  claim: ClaimRow
): (success: boolean) => void {
  return (
    deps.measureDelivery?.({
      consumerId: claim.consumer_id,
      attempt: claim.attempts + 1,
      eligibleAtMs: new Date(claim.available_at).getTime(),
    }) ?? (() => undefined)
  );
}

async function recoverClaimConflict(
  args: ClaimCommitArgs,
  finish: (success: boolean) => void,
  error: unknown
): Promise<{ processed: number; exhausted: number }> {
  finish(false);
  if (!isTransientConflict(error)) throw error;
  await rescheduleConflict(args.deps, args.claim, error);
  args.notifyUserIds.clear();
  args.afterCommit.length = 0;
  return { processed: 0, exhausted: 0 };
}

async function commitLockedTx(
  args: ClaimCommitArgs,
  onLocked: () => void,
  extra: Pick<ProcessClaimsArgs, 'preparedHandler' | 'preloadedEvent'> = {}
): Promise<{ processed: number; exhausted: number }> {
  try {
    return await args.deps.db.transaction(async (tx) => {
      args.notifyUserIds.clear();
      args.afterCommit.length = 0;
      const nowIso = new Date(args.deps.clock.now()).toISOString();
      const state = await lockAndLoadClaim(
        tx,
        args.claim,
        nowIso,
        extra.preloadedEvent
      );
      if (!state.locked) return { processed: 0, exhausted: 0 };
      onLocked();
      let handlerFailure:
        | { readonly error: string; readonly policy: OutboxRetryPolicy }
        | undefined;
      const outcome = await processClaims({
        ...args,
        ...extra,
        ...(state.event === null
          ? { preloadedMissingEventId: args.claim.event_id }
          : { preloadedEvent: state.event }),
        tx,
        claims: [args.claim],
        useSavepoint: false,
        onHandlerFailure: (failure) => {
          handlerFailure = failure;
        },
      });
      if (handlerFailure !== undefined) {
        throw new OutboxDeliveryRollback(handlerFailure);
      }
      return outcome;
    }, 'serializable-pipelined-begin');
  } catch (error: unknown) {
    if (!(error instanceof OutboxDeliveryRollback)) throw error;
    args.notifyUserIds.clear();
    args.afterCommit.length = 0;
    const parked = await args.deps.db.transaction((tx) =>
      failDelivery({
        tx,
        clock: args.deps.clock,
        claim: args.claim,
        policy: error.failure.policy,
        error: error.failure.error,
        log: args.log,
        permanent: false,
      })
    );
    return { processed: 0, exhausted: parked ? 1 : 0 };
  }
}

async function commitUnpreparedClaim(
  args: ClaimCommitArgs
): Promise<{ processed: number; exhausted: number }> {
  let timer: ((success: boolean) => void) | undefined;
  const finish = (success: boolean): void => timer?.(success);
  try {
    const result = await commitLockedTx(
      args,
      () => {
        timer ??= startDeliveryTimer(args.deps, args.claim);
      },
      args.claim.event === undefined ? {} : { preloadedEvent: args.claim.event }
    );
    finish(result.processed > 0);
    return result;
  } catch (error) {
    return recoverClaimConflict(args, finish, error);
  }
}

async function completePassedOnClaim(
  { deps, claim, afterCommit, log }: ClaimCommitArgs,
  consumer: OutboxConsumerDef,
  prepared: {
    readonly event: PendingEventRow;
    readonly runBound: OutboxPreparedHandler;
  }
): Promise<{ processed: number; exhausted: number }> {
  const passedOn = await prepared.runBound({
    tx: deps.db,
    clock: deps.clock,
    createId: deps.createId,
  });
  let completed = false;
  const complete = async (): Promise<DeliveryResult> => {
    completed = await completeHeldClaim(deps.db, claim, deps.clock);
    return { ok: true, parked: false, notifyUserIds: [] };
  };
  try {
    await (deps.observeDelivery?.(
      deliveryInfo(consumer, prepared.event, claim),
      complete
    ) ?? complete());
  } catch (error) {
    if (completed && passedOn?.afterCommit !== undefined)
      await runPostCommitObservers(
        [passedOn.afterCommit],
        deps.db,
        log,
        claim.consumer_id
      );
    throw error;
  }
  if (completed && passedOn?.afterCommit !== undefined)
    afterCommit.push(passedOn.afterCommit);
  return { processed: completed ? 1 : 0, exhausted: 0 };
}

async function commitPreparedClaim(
  args: ClaimCommitArgs,
  consumer: OutboxConsumerDef
): Promise<{ processed: number; exhausted: number }> {
  if (args.deps.clock.now() >= Date.parse(args.claim.claimed_until))
    return { processed: 0, exhausted: 0 };
  const early = await rememberedPassOn(args.claim.event_id, consumer.id);
  if (early !== undefined)
    return finishEarlyPassOn(args, consumer, early, completePassedOnClaim);
  const { deps, claim, log } = args;
  let finish = (_success: boolean): void => undefined;
  try {
    const prepared = await prepareClaimOutsideTx({
      db: deps.db,
      clock: deps.clock,
      createId: deps.createId,
      ...(deps.objectStore === undefined
        ? {}
        : { objectStore: deps.objectStore }),
      consumer,
      claim,
      log,
      onReady: () => {
        finish = startDeliveryTimer(deps, claim);
      },
    });
    if (prepared.kind === 'done') {
      finish(false);
      return prepared.result;
    }
    if (consumer.writesNothing === true) {
      finish(true);
      finish = () => undefined;
      return await completePassedOnClaim(args, consumer, prepared);
    }
    const result = await commitLockedTx(args, () => undefined, {
      preparedHandler: prepared.runBound,
      preloadedEvent: prepared.event,
    });
    finish(result.processed > 0);
    return result;
  } catch (error) {
    return recoverClaimConflict(args, finish, error);
  }
}

async function commitClaim(
  args: ClaimCommitArgs
): Promise<{ processed: number; exhausted: number }> {
  const consumer = args.deps.registry.get(args.claim.consumer_id);
  if (consumer?.prepareAndBind !== undefined) {
    return commitPreparedClaim(args, consumer);
  }
  return commitUnpreparedClaim(args);
}

export type { DeliveryInfo, DeliveryResult, ObserveDelivery };
export { kickRememberedPassOns, settleRememberedPassOns };
