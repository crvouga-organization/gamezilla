import type { Timers } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { resolveQueryHydrates } from '@platform/sync-engine-shared/define-query';
import { withFrameworkTopicMap } from '@platform/sync-engine-shared/framework-topic-map';
import { warnPush } from '@platform/sync-engine-shared/is-pubsub-closed-error';
import type {
  QueryChannelsCtx,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { attachPush } from './attach-push';
import type { HeldTopicProgram } from './held-topic-program';
import type { MergeApplierDeps } from './merge';
import type { OutboundLiveBuffer } from './optimistic-fanout';
import type { SubscriptionRuntime } from './subscription-runtime';

export type SyncEnginePushOptions = {
  readonly queryRegistry: QueryRegistry;
  readonly createPubSub: () => PubSub | null;
  readonly getChannelsCtx: () => QueryChannelsCtx;
  readonly onBindTopicRefresh?: (refresh: () => void) => void;
  readonly rowImageFanout?: boolean;
  readonly bufferOutboundLive?: boolean;
  readonly topicMap?: TopicMap;
  readonly heldTopicProgram?: HeldTopicProgram | undefined;
  readonly defaultEntryChannel?: (
    params: unknown,
    ctx: QueryChannelsCtx
  ) => readonly Topic[];
  readonly canSubscribe?: (topic: Topic, ctx: QueryChannelsCtx) => boolean;
};

type PushAttachState = {
  readonly connected: boolean;
  readonly options: {
    readonly push?: SyncEnginePushOptions;
    readonly db: SqlClient;
    readonly timers: Timers;
    readonly now: () => number;
  };
  readonly runtime: SubscriptionRuntime;
  readonly bus: {
    readonly subscribe: (
      listener: (tables: ReadonlySet<string>) => void
    ) => () => void;
  };
  readonly outboundLive: OutboundLiveBuffer | null;
  disposePush: (() => void) | null;
  refreshTopics: (() => void) | null;
  rereadTopics: ((topics: readonly string[]) => void) | null;
  pushPubSub: PubSub | null;
};

function flushOutboundLive(state: PushAttachState): void {
  const pubsub = state.pushPubSub;
  const buf = state.outboundLive;
  if (pubsub === null || buf === null) return;
  void buf.flush(pubsub);
}

async function resolvePushQueryHydrates(
  registry: QueryRegistry
): Promise<void> {
  await Promise.all(
    Object.values(registry).map((query) =>
      isResultQuery(query) ? Promise.resolve([]) : resolveQueryHydrates(query)
    )
  );
}

function tryCreatePushPubSub(createPubSub: () => PubSub | null): PubSub | null {
  try {
    return createPubSub();
  } catch (error: unknown) {
    warnPush('[push] pubsub unavailable; continuing without live push', error);
    return null;
  }
}

function requirePushPubSub(createPubSub: () => PubSub | null): PubSub {
  const next = tryCreatePushPubSub(createPubSub);
  if (next === null) {
    throw new Error('pubsub unavailable');
  }
  return next;
}

function bindConfiguredPush(
  state: PushAttachState,
  push: SyncEnginePushOptions,
  created: PubSub,
  getMergeDeps: () => MergeApplierDeps
): void {
  let pubsub = created;
  state.pushPubSub = pubsub;
  const topicMap = withFrameworkTopicMap(push.topicMap);
  state.disposePush = attachPush({
    pubsub,
    runtime: state.runtime,
    queryRegistry: push.queryRegistry,
    getChannelsCtx: push.getChannelsCtx,
    db: state.options.db,
    now: state.options.now,
    getMergeDeps,
    ...(push.rowImageFanout === true ? { rowImageFanout: true } : {}),
    remakePubSub: () => {
      pubsub = requirePushPubSub(push.createPubSub);
      return pubsub;
    },
    onPubSubChanged: (next) => {
      state.pushPubSub = next;
      flushOutboundLive(state);
    },
    onBindTopicRefresh: (refresh) => {
      state.refreshTopics = refresh;
      push.onBindTopicRefresh?.(refresh);
    },
    onBindTopicReread: (reread) => {
      state.rereadTopics = reread;
    },
    ...(topicMap !== undefined ? { topicMap } : {}),
    heldTopicProgram: push.heldTopicProgram,
    ...(push.defaultEntryChannel !== undefined
      ? { defaultEntryChannel: push.defaultEntryChannel }
      : {}),
    ...(push.canSubscribe !== undefined
      ? { canSubscribe: push.canSubscribe }
      : {}),
    timers: state.options.timers,
    onTablesChanged: (listener) => state.bus.subscribe(listener),
  });
  flushOutboundLive(state);
}

export function detachPush(state: PushAttachState): void {
  state.disposePush?.();
  state.disposePush = null;
  state.refreshTopics = null;
  state.rereadTopics = null;
  state.pushPubSub = null;
}

function abandonPushAttach(state: PushAttachState): void {
  try {
    state.disposePush?.();
  } catch (error: unknown) {
    warnPush('[push] dispose failed while abandoning live push', error);
  }
  try {
    state.pushPubSub?.close();
  } catch (error: unknown) {
    warnPush('[push] pubsub close failed while abandoning live push', error);
  }
  state.disposePush = null;
  state.pushPubSub = null;
}

export async function attachPushIfConfigured(
  state: PushAttachState,
  getMergeDeps: () => MergeApplierDeps
): Promise<void> {
  const push = state.options.push;
  if (push === undefined || state.disposePush !== null) {
    return;
  }
  try {
    await resolvePushQueryHydrates(push.queryRegistry);
    if (!state.connected || state.disposePush !== null) return;
    const created = tryCreatePushPubSub(push.createPubSub);
    if (created === null) return;
    bindConfiguredPush(state, push, created, getMergeDeps);
  } catch (error: unknown) {
    warnPush('[push] attach failed; continuing without live push', error);
    abandonPushAttach(state);
  }
}
