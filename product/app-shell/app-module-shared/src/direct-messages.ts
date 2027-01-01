import type {
  LiveRequest,
  PubSub,
  PubSubMux,
} from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';

type Handler = (data: unknown) => void;

export type DirectMessages = {
  readonly subscribe: (topic: Topic, handler: Handler) => () => void;
  readonly heardFrom: (live: PubSub | null) => PubSub | null;
  readonly mux?: PubSubMux | undefined;
  readonly liveRequest?: LiveRequest | undefined;
  onMux?: ((mux: PubSubMux) => void) | undefined;
};

function isSyncPush(data: unknown): boolean {
  return typeof data === 'object' && data !== null && 'pushSeq' in data;
}

export function createDirectMessages(): DirectMessages {
  const listeners = new Map<Topic, Set<Handler>>();
  let active: PubSub | null = null;
  const announce = (topic: Topic, data: unknown): void => {
    for (const handler of [...(listeners.get(topic) ?? [])]) handler(data);
  };
  const direct: DirectMessages = {
    get mux() {
      return active?.mux;
    },
    get liveRequest() {
      return active?.liveRequest;
    },
    subscribe(topic, handler) {
      const handlers = listeners.get(topic) ?? new Set<Handler>();
      handlers.add(handler);
      listeners.set(topic, handlers);
      return () => {
        handlers.delete(handler);
      };
    },
    heardFrom(live) {
      active = live;
      if (live === null) return null;
      const sync = () => {
        if (live.mux !== undefined) direct.onMux?.(live.mux);
      };
      sync();
      live.onStatus(sync);
      const { publishBatch } = live;
      return {
        get liveRequest() {
          return active === live ? live.liveRequest : undefined;
        },
        publish: (topic, data) => live.publish(topic, data),
        ...(publishBatch === undefined
          ? {}
          : { publishBatch: (messages) => publishBatch.call(live, messages) }),
        subscribe: (topic, handler) =>
          live.subscribe(topic, (data) => {
            handler(data);
            if (!isSyncPush(data)) announce(topic, data);
          }),
        status: () => live.status(),
        connection: () => live.connection?.() ?? null,
        look: async (how) => (await live.look?.(how)) ?? false,
        onStatus: (listener) => live.onStatus(listener),
        close: () => live.close(),
      };
    },
  };
  return direct;
}
