import type {
  PubSub,
  PubSubBatchMessage,
  PubSubStatus,
} from '@pkgs/pubsub-root-shared-ts/interface';
import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';

type PendingSub = {
  readonly topic: Topic;
  readonly handler: (data: unknown) => void;
  unsub?: (() => void) | undefined;
  removed?: boolean | undefined;
};

type LazyPubSubState = {
  loaded: PubSub | null;
  pending: Promise<PubSub> | null;
  closed: boolean;
  readonly subs: PendingSub[];
  readonly statusListeners: Set<(s: PubSubStatus) => void>;
  readonly statusUnsubs: (() => void)[];
};

function attachPubSubState(args: {
  readonly instance: PubSub;
  readonly subs: readonly PendingSub[];
  readonly statusListeners: ReadonlySet<(s: PubSubStatus) => void>;
  readonly statusUnsubs: (() => void)[];
}): void {
  for (const entry of args.subs) {
    if (!entry.removed) {
      entry.unsub = args.instance.subscribe(entry.topic, entry.handler);
    }
  }
  for (const cb of args.statusListeners) {
    args.statusUnsubs.push(args.instance.onStatus(cb));
  }
  const currentStatus = args.instance.status();
  for (const cb of args.statusListeners) cb(currentStatus);
}

function createLazyPubSubLoader(
  state: LazyPubSubState,
  loadPubSub: () => Promise<PubSub>
): () => Promise<PubSub> {
  return () => {
    if (state.loaded !== null) return Promise.resolve(state.loaded);
    state.pending ??= loadPubSub()
      .then((instance) => {
        state.loaded = instance;
        if (state.closed) {
          instance.close();
          return instance;
        }
        attachPubSubState({
          instance,
          subs: state.subs,
          statusListeners: state.statusListeners,
          statusUnsubs: state.statusUnsubs,
        });
        return instance;
      })
      .catch((error: unknown) => {
        state.pending = null;
        throw error;
      });
    return state.pending;
  };
}

export function createLazyWebSocketPubSub(
  loadPubSub: () => Promise<PubSub>
): PubSub {
  const state: LazyPubSubState = {
    loaded: null,
    pending: null,
    closed: false,
    subs: [],
    statusListeners: new Set(),
    statusUnsubs: [],
  };
  const isClosed = (): boolean => state.closed;
  const ensureLoaded = createLazyPubSubLoader(state, loadPubSub);
  return {
    publish: async (topic, data) => {
      if (isClosed()) return;
      const instance = await ensureLoaded();
      if (!isClosed()) return instance.publish(topic, data);
    },
    publishBatch: async (messages: readonly PubSubBatchMessage[]) => {
      if (isClosed()) return;
      const instance = await ensureLoaded();
      if (!isClosed()) return instance.publishBatch?.(messages);
    },
    subscribe: (topic, handler) => {
      if (state.loaded !== null) return state.loaded.subscribe(topic, handler);
      const entry: PendingSub = { topic, handler };
      state.subs.push(entry);
      void ensureLoaded();
      return () => {
        entry.removed = true;
        entry.unsub?.();
      };
    },
    status: () =>
      state.closed ? 'down' : (state.loaded?.status() ?? 'connecting'),
    connection: () => state.loaded?.connection?.() ?? null,
    onStatus: (cb) => {
      if (state.loaded !== null) return state.loaded.onStatus(cb);
      state.statusListeners.add(cb);
      return () => {
        state.statusListeners.delete(cb);
      };
    },
    close: () => {
      state.closed = true;
      for (const stop of state.statusUnsubs.splice(0)) stop();
      state.statusListeners.clear();
      for (const entry of state.subs.splice(0)) {
        entry.removed = true;
        entry.unsub?.();
      }
      state.loaded?.close();
    },
  };
}
