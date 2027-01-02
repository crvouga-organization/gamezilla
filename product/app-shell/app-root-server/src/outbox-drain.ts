import { SpanStatusCode } from '@opentelemetry/api';
import { present } from '@platform/assert-shared/present';
import type { Clock } from '@platform/clock-shared/types';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { ATTR } from '@platform/observability-shared/attributes';
import {
  createServiceRecorder,
  type ServiceRecorder,
} from '@platform/observability-shared/experience-metrics';
import { beginSyncMeasurement } from '@platform/observability-shared/metric-contract';
import { observeSync, withSpan } from '@platform/observability-shared/span';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { ClaimRow } from '@platform/outbox-shared/delivery-claim';
import {
  type DrainOutboxDeps,
  drainOutboxPass,
  kickRememberedPassOns,
  type ObserveDelivery,
  settleRememberedPassOns,
} from '@platform/outbox-shared/drain';
import { hasDueOutboxWork } from '@platform/outbox-shared/due-work';
import {
  rememberedOutboxJournal,
  withRememberedOutboxEvents,
} from '@platform/outbox-shared/remembered-events';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { withPostgresTransactionBatching } from '@platform/sql-client-postgres-server/batch-postgres-tx';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { CreateId } from '@platform/uuid-shared/create-id';
import {
  type CapturedTransaction,
  optionalDrainBounds,
  orderedPublishes,
  type PublishQueue,
  publishRaisedChanges,
  type RaisedChanges,
  raiseDeliveredChanges,
  settleDrainWithPostCommits,
  wrapConsumerTxWith,
} from './outbox-drain-notify';
import {
  capturedOutboxScope,
  consumersForEvents,
  extendEventTypes,
} from './outbox-event-scope';
import {
  countExhaustedOutboxDeliveries,
  longestReadyAgeReporter,
} from './outbox-health';
import {
  getOutboxConsumerRegistry,
  nextComposedCheckpoint,
  prepareOutboxConsumers,
  requestOutboxRegistry,
  setOutboxConsumerRegistry,
  setOutboxDrainPreparation,
  topicMapForRegistry,
} from './outbox-registry';
import {
  type OutboxServiceTargets,
  outboxServiceTargets,
} from './outbox-service-targets';

export {
  getOutboxConsumerRegistry,
  nextComposedCheckpoint,
  prepareOutboxConsumers,
  requestOutboxRegistry,
  setOutboxConsumerRegistry,
  setOutboxDrainPreparation,
};

const observeOutboxDelivery: ObserveDelivery = (info, run) =>
  withSpan(
    'outbox.deliver',
    async (span) => {
      const result = await run();
      if (!result.ok) {
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: result.failure ?? 'delivery failed',
        });
      }
      return result;
    },
    {
      [ATTR.APP_OUTBOX_CONSUMER]: info.consumerId,
      [ATTR.APP_OUTBOX_EVENT_TYPE]: info.eventType,
      [ATTR.APP_OUTBOX_EVENT_ID]: info.eventId,
      [ATTR.APP_OUTBOX_ATTEMPT]: info.attempt,
      [ATTR.CODE_FILE_PATH]:
        'product/app-shell/app-root-server/src/outbox-drain.ts',
      [ATTR.CODE_FUNCTION_NAME]: 'observeOutboxDelivery',
    }
  );

type DrainAndNotifyArgs = {
  readonly db: SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly pubsub?: PubSub | null;
  readonly objectStore: ObjectStore;
  readonly consumerRegistry?: OutboxConsumerRegistry;
  readonly foregroundConsumerRegistry?: OutboxConsumerRegistry;
  readonly eventIds?: readonly string[];
  readonly causationIds?: readonly string[];
  readonly eventTypes?: readonly string[];
  readonly reconcileSinceMs?: number;
  readonly topicMap?: TopicMap;
  readonly nextCheckpoint?: () => string;
  readonly maxPasses?: number;
  readonly limit?: number;
  readonly shouldYield?: () => boolean;
  readonly afterBatch?: (processed: number) => Promise<void>;
  readonly service?: ServiceRecorder;
  readonly reportReadyAge?: (elapsedMs: number) => void;
  readonly onLeaseReleaseFailed?: (claims: readonly ClaimRow[]) => void;
};

type AfterDelivery = NonNullable<DrainOutboxDeps['afterDelivery']>;

type PendingDelivery = {
  readonly capture: CapturedTransaction;
  readonly dueAtMs: number | null;
  readonly raised: RaisedChanges | undefined;
};

type PassTracker = {
  readonly attempted: CapturedTransaction[];
  running: CapturedTransaction | undefined;
  raised: RaisedChanges | undefined;
  readonly committed: CapturedTransaction[];
  pending: PendingDelivery | undefined;
  foregroundProcessed: number;
};

type PassState = {
  eventIds: Set<string> | undefined;
  eventTypes: Set<string> | undefined;
};

type PassContext = {
  readonly publishes: PublishQueue;
  readonly scheduleAfterCommit: (run: () => Promise<void>) => void;
  readonly args: DrainAndNotifyArgs;
  readonly consumers: OutboxConsumerRegistry;
  readonly targets: OutboxServiceTargets;
  readonly state: PassState;
  readonly reportReadyAge: (elapsedMs: number) => void;
};

type PassOutcome = {
  readonly processed: number;
  readonly more: boolean;
};

export async function drainAndNotifyOutbox(
  args: DrainAndNotifyArgs
): Promise<number> {
  if (args.causationIds?.length === 0) return 0;
  const consumers = args.consumerRegistry ?? getOutboxConsumerRegistry();
  const db = withPostgresTransactionBatching(args.db);
  const passArgs = withComposedTopicMap(
    db === args.db ? args : { ...args, db },
    consumers
  );
  const targets = drainServiceTargets(args);
  const eventIds =
    args.eventIds === undefined ? undefined : new Set(args.eventIds);
  if (eventIds?.size === 0) return 0;
  const state: PassState = {
    eventIds,
    eventTypes:
      args.eventTypes === undefined ? undefined : new Set(args.eventTypes),
  };
  const reportReadyAge = args.reportReadyAge ?? longestReadyAgeReporter();
  const publishes = orderedPublishes();
  const postCommits: Promise<void>[] = [];
  const scheduleAfterCommit = (run: () => Promise<void>): void => {
    postCommits.push(run());
  };
  const context: PassContext = {
    args: passArgs,
    consumers,
    targets,
    state,
    reportReadyAge,
    publishes,
    scheduleAfterCommit,
  };
  const runPasses = async () => {
    try {
      return await drainPasses(context, args.maxPasses ?? 8);
    } finally {
      await settleRememberedPassOns();
    }
  };
  return settleDrainWithPostCommits(
    () =>
      rememberedOutboxJournal() === undefined
        ? withRememberedOutboxEvents(runPasses)
        : runPasses(),
    () => [publishes.sent(), ...postCommits]
  );
}

type SinglePassResult = PassOutcome & {
  readonly committedCaptures: readonly WriteCaptureSnapshot[];
};

async function runSinglePass(
  context: PassContext,
  isLastPass: boolean,
  scheduleAfterCommit: (run: () => Promise<void>) => void,
  drainChildren?: (capture: WriteCaptureSnapshot) => Promise<number>
): Promise<SinglePassResult> {
  const { args, consumers, state } = context;
  const capture = capturedPass({
    context,
    registry:
      state.eventTypes === undefined
        ? consumers
        : consumersForEvents(consumers, state.eventTypes),
    eventIds: state.eventIds === undefined ? undefined : [...state.eventIds],
    scheduleAfterCommit,
    ...(drainChildren === undefined ? {} : { drainChildren }),
  });
  const result = await drainOutboxPass(capture.deps);
  const committedCaptures = capture.committed.map((part) => part.getCapture());
  const totalProcessed = result.processed + capture.foregroundProcessed();
  if (state.eventIds !== undefined) {
    const captured = capturedOutboxScope(committedCaptures, args.clock.now());
    for (const id of captured.eventIds) state.eventIds.add(id);
    state.eventTypes = extendEventTypes(state.eventTypes, captured.eventTypes);
  }
  if (result.processed === 0 || isLastPass) {
    return { processed: totalProcessed, more: false, committedCaptures };
  }
  const eventWrites = capture.attempted.some((part) =>
    part.getCapture().tables.includes('outbox_events')
  );
  const more =
    eventWrites ||
    ((capture.deps.eventIds === undefined || !result.drainedWholeBatch) &&
      (await hasDueOutboxWork(capture.deps)));
  return { processed: totalProcessed, more, committedCaptures };
}

async function drainScopedPasses(
  context: PassContext,
  maxPasses: number
): Promise<number> {
  let processed = 0;
  for (let pass = 0; pass < maxPasses; pass++) {
    const outcome = await runSinglePass(
      context,
      pass + 1 >= maxPasses,
      context.scheduleAfterCommit
    );
    processed += outcome.processed;
    if (!outcome.more) break;
  }
  return processed;
}

async function drainCapturedForegroundChildren(
  context: PassContext,
  captures: readonly WriteCaptureSnapshot[],
  scheduleAfterCommit: (run: () => Promise<void>) => void
): Promise<number> {
  if (captures.length === 0) return 0;
  const foreground =
    context.args.foregroundConsumerRegistry ??
    requestOutboxRegistry(context.consumers);
  if (foreground.all().length === 0) return 0;
  const scoped = capturedOutboxScope(captures, {
    nowMs: context.args.clock.now(),
    consumers: foreground,
  });
  if (scoped.eventIds.length === 0) return 0;
  const { shouldYield, limit, reconcileSinceMs, afterBatch, ...childArgs } =
    context.args;
  void [shouldYield, limit, reconcileSinceMs, afterBatch];
  return drainScopedPasses(
    {
      ...context,
      scheduleAfterCommit,
      args: childArgs,
      consumers: foreground,
      state: {
        eventIds: new Set(scoped.eventIds),
        eventTypes:
          scoped.eventTypes === undefined
            ? undefined
            : new Set(scoped.eventTypes),
      },
    },
    context.args.maxPasses ?? 8
  );
}

async function drainPasses(
  context: PassContext,
  maxPasses: number
): Promise<number> {
  let processed = 0;
  for (let pass = 0; pass < maxPasses; pass++) {
    const outcome = await drainPass(context, pass + 1 >= maxPasses);
    processed += outcome.processed;
    await context.args.afterBatch?.(outcome.processed);
    if (!outcome.more) break;
  }
  return processed;
}

async function drainPass(
  context: PassContext,
  isLastPass: boolean
): Promise<PassOutcome> {
  if (context.state.eventIds !== undefined) {
    const outcome = await runSinglePass(
      context,
      isLastPass,
      context.scheduleAfterCommit
    );
    return { processed: outcome.processed, more: outcome.more };
  }
  const passPostCommits: Promise<void>[] = [];
  const schedulePassAfterCommit = (run: () => Promise<void>): void => {
    passPostCommits.push(run());
  };
  let outcome: SinglePassResult;
  try {
    outcome = await runSinglePass(
      context,
      isLastPass,
      schedulePassAfterCommit,
      (committedCapture) =>
        drainCapturedForegroundChildren(
          context,
          [committedCapture],
          schedulePassAfterCommit
        )
    );
  } finally {
    if (passPostCommits.length > 0) await Promise.all(passPostCommits);
  }
  return { processed: outcome.processed, more: outcome.more };
}

function drainServiceTargets(args: DrainAndNotifyArgs): OutboxServiceTargets {
  return outboxServiceTargets(
    args.service ?? createServiceRecorder(),
    args.clock
  );
}

function withComposedTopicMap(
  args: DrainAndNotifyArgs,
  consumers: OutboxConsumerRegistry
): DrainAndNotifyArgs {
  const topicMap = args.topicMap ?? topicMapForRegistry(consumers);
  return topicMap === undefined ? args : { ...args, topicMap };
}

export function kickRequestPassOns(args: {
  readonly db: SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly objectStore: ObjectStore;
  readonly registry: OutboxConsumerRegistry;
  readonly eventIds?: readonly string[];
}): void {
  kickRememberedPassOns({
    ...args,
    measureDelivery: measureDeliveryFor(args.clock, args.registry),
  });
}

function kickCapturedPassOns(
  context: PassContext,
  capture: WriteCaptureSnapshot
): void {
  const { args, consumers, state } = context;
  if (
    state.eventIds !== undefined &&
    (args.shouldYield !== undefined || args.limit !== undefined)
  )
    return;
  const targetConsumers =
    state.eventIds === undefined ? requestOutboxRegistry(consumers) : consumers;
  const scoped = capturedOutboxScope([capture], {
    nowMs: args.clock.now(),
    consumers: targetConsumers,
  });
  if (scoped.eventIds.length === 0) return;
  kickRequestPassOns({
    db: args.db,
    clock: args.clock,
    createId: args.createId,
    objectStore: args.objectStore,
    registry:
      scoped.eventTypes === undefined
        ? targetConsumers
        : consumersForEvents(targetConsumers, new Set(scoped.eventTypes)),
    eventIds: scoped.eventIds,
  });
}

function measureDeliveryFor(
  clock: Clock,
  registry: OutboxConsumerRegistry
): NonNullable<DrainOutboxDeps['measureDelivery']> {
  return (info) =>
    info.attempt === 1 && registry.get(info.consumerId)?.delivery === undefined
      ? beginSyncMeasurement('delivery', clock.now() - info.eligibleAtMs)
      : () => undefined;
}

function observeDeliveryFor(tracker: PassTracker): ObserveDelivery {
  return (info, run) => {
    const capture = tracker.running;
    return observeOutboxDelivery(info, async () => {
      const result = await run();
      if (result.ok && capture !== undefined)
        tracker.pending = {
          capture,
          dueAtMs: info.dueAtMs,
          raised: tracker.raised,
        };
      return result;
    });
  };
}

function afterDeliveryFor(
  context: PassContext,
  tracker: PassTracker,
  drainChildren?: (capture: WriteCaptureSnapshot) => Promise<number>
): AfterDelivery {
  const { args, targets, publishes } = context;
  return async (result) => {
    const pending = result.processed > 0 ? tracker.pending : undefined;
    let committedCapture: WriteCaptureSnapshot | undefined;
    if (pending !== undefined) {
      tracker.committed.push(pending.capture);
      committedCapture = pending.capture.getCapture();
      targets.noticesDelivered(pending.dueAtMs, committedCapture);
    }
    tracker.pending = undefined;
    tracker.running = undefined;
    countExhaustedOutboxDeliveries(result.exhausted);
    targets.finished(result);
    if (committedCapture !== undefined) {
      kickCapturedPassOns(context, committedCapture);
    }
    if (pending?.raised !== undefined)
      publishRaisedChanges(args, pending.raised, publishes.later);
    if (committedCapture !== undefined && drainChildren !== undefined) {
      tracker.foregroundProcessed += await drainChildren(committedCapture);
    }
  };
}

function capturedPass(input: {
  readonly context: PassContext;
  readonly registry: OutboxConsumerRegistry;
  readonly eventIds: readonly string[] | undefined;
  readonly scheduleAfterCommit: (run: () => Promise<void>) => void;
  readonly drainChildren?: (capture: WriteCaptureSnapshot) => Promise<number>;
}) {
  const { context, registry, eventIds, scheduleAfterCommit, drainChildren } =
    input;
  const { args, targets, reportReadyAge } = context;
  const tracker: PassTracker = {
    attempted: [],
    committed: [],
    running: undefined,
    raised: undefined,
    pending: undefined,
    foregroundProcessed: 0,
  };
  const deps: DrainOutboxDeps = {
    db: args.db,
    clock: args.clock,
    createId: args.createId,
    registry,
    objectStore: args.objectStore,
    observePhase: (stage, run) => observeSync(stage, run),
    measureDelivery: measureDeliveryFor(args.clock, registry),
    observeOldestReady: (ms) =>
      reportReadyAge(ms === null ? 0 : args.clock.now() - ms),
    observeClaimed: targets.claimed,
    ...(args.shouldYield ? { shouldYield: args.shouldYield } : {}),
    ...(args.onLeaseReleaseFailed === undefined
      ? {}
      : { onLeaseReleaseFailed: args.onLeaseReleaseFailed }),
    afterDelivery: afterDeliveryFor(context, tracker, drainChildren),
    scheduleAfterCommit,
    observeDelivery: observeDeliveryFor(tracker),
    beforeDelivered: async ({ notifyUserIds, markProcessed }) => {
      const captured = present(tracker.running, 'the delivery being handled');
      tracker.raised = await raiseDeliveredChanges(args, registry, {
        transaction: captured.transaction,
        capture: captured.getCapture(),
        notifyUserIds,
        onBeforeFinalWrite: markProcessed,
      });
    },
    ...optionalDrainBounds(args, eventIds),
    wrapConsumerTx: wrapConsumerTxWith(args, (captured) => {
      tracker.attempted.push(captured);
      tracker.running = captured;
      tracker.raised = undefined;
    }),
  };
  return {
    deps,
    attempted: tracker.attempted,
    committed: tracker.committed,
    foregroundProcessed: () => tracker.foregroundProcessed,
  };
}
