import { boundedAttemptsAsync } from '@platform/async-shared/bounded-iteration';
import {
  deferredModule,
  isDeferredDownloadError,
} from '@platform/async-shared/deferred';
import type { Timers } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { warnPush } from '@platform/sync-engine-shared/is-pubsub-closed-error';
import type {
  QueryChannelsCtx,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { withFrameworkTopicMap } from '@platform/sync-engine-shared/topic-map';
import type { OwnSave } from '@platform/sync-engine-snapshots-client/list-positions';
import { describeQueries } from '@platform/sync-engine-snapshots-client/query-statements';
import type { attachPush as AttachPush } from './attach-push';
import type { HeldTopicProgram } from './held-topic-program';
import type { MergeApplierDeps } from './merge';
import type { SubscriptionRuntime } from './subscription-runtime';

const LIVE_UPDATES = deferredModule(() => import('./attach-push'));

const DOWNLOAD_AGAIN_AFTER_MS = 30_000;
const DOWNLOADS_TRIED = 120;

export type SyncEnginePushOptions = {
  readonly queryRegistry: QueryRegistry;
  readonly createPubSub: () => PubSub | null;
  readonly getChannelsCtx: () => QueryChannelsCtx;
  readonly onBindTopicRefresh?: (refresh: () => void) => void;
  readonly rowImageFanout?: boolean;
  readonly topicMap?: TopicMap;
  readonly heldTopicProgram?: HeldTopicProgram | undefined;
  readonly defaultEntryChannel?: (
    params: unknown,
    ctx: QueryChannelsCtx
  ) => readonly Topic[];
  readonly canSubscribe?: (topic: Topic, ctx: QueryChannelsCtx) => boolean;
};

export type PushAttachState = {
  readonly connected: boolean;
  readonly canAttachPush?: () => boolean;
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
  disposePush: (() => void) | null;
  refreshTopics: (() => void) | null;
  settleEchoes: ((saved: OwnSave) => Promise<void>) | null;
  pushPubSub: PubSub | null;
};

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

type Connecting = {
  readonly push: SyncEnginePushOptions;
  readonly created: PubSub;
};

function bindConfiguredPush(
  attachPush: typeof AttachPush,
  state: PushAttachState,
  { push, created }: Connecting,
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
    },
    onBindTopicRefresh: (refresh) => {
      state.refreshTopics = refresh;
      push.onBindTopicRefresh?.(refresh);
    },
    onBindEchoes: (settleEchoes) => {
      state.settleEchoes = settleEchoes;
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
}

export function detachPush(state: PushAttachState): void {
  try {
    state.disposePush?.();
  } catch (error: unknown) {
    warnPush('[push] dispose failed while leaving live push', error);
  }
  try {
    state.pushPubSub?.close();
  } catch (error: unknown) {
    warnPush('[push] pubsub close failed while leaving live push', error);
  }
  state.disposePush = null;
  state.refreshTopics = null;
  state.settleEchoes = null;
  state.pushPubSub = null;
}

function goOnWithoutPush({ runtime }: PushAttachState): void {
  runtime.checks.setLink(null);
  runtime.checks.linkChanged();
}

type Download = typeof LIVE_UPDATES.load;

async function attachUnlessLost(
  state: PushAttachState,
  getMergeDeps: () => MergeApplierDeps,
  download: Download
): Promise<boolean> {
  const push = state.options.push;
  if (push === undefined || state.disposePush !== null) return true;
  try {
    const [{ attachPush }] = await Promise.all([
      download(),
      describeQueries(push.queryRegistry),
    ]);
    if (
      !state.connected ||
      state.disposePush !== null ||
      state.canAttachPush?.() === false
    )
      return true;
    const created = tryCreatePushPubSub(push.createPubSub);
    if (created === null) goOnWithoutPush(state);
    else bindConfiguredPush(attachPush, state, { push, created }, getMergeDeps);
    return true;
  } catch (error: unknown) {
    warnPush('[push] attach failed; continuing without live push', error);
    detachPush(state);
    goOnWithoutPush(state);
    return !isDeferredDownloadError(error);
  }
}

export async function attachPushIfConfigured(
  state: PushAttachState,
  getMergeDeps: () => MergeApplierDeps,
  download: Download = LIVE_UPDATES.load
): Promise<void> {
  if (await attachUnlessLost(state, getMergeDeps, download)) return;
  void boundedAttemptsAsync(DOWNLOADS_TRIED, async () => {
    await new Promise<void>((resolve) => {
      state.options.timers.setTimeout(resolve, DOWNLOAD_AGAIN_AFTER_MS);
    });
    return (
      !state.connected ||
      (await attachUnlessLost(state, getMergeDeps, download)) ||
      undefined
    );
  });
}
