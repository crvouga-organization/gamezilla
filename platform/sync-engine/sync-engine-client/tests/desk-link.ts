import type { PubSub, PubSubStatus } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';

type Look = 'now' | 'patiently';

type OpenLink = {
  readonly positions: Map<Topic, string>;
  readonly returnWithinMs: number;
};

export type DeskLink = {
  readonly pubsub: PubSub;
  readonly looks: Look[];
  readonly open: () => void;
  readonly lose: () => void;
  readonly deliver: (topic: Topic, message: unknown) => void;
};

function createStatus() {
  const listeners = new Set<(status: PubSubStatus) => void>();
  let status: PubSubStatus = 'connecting';
  return {
    current: () => status,
    show(next: PubSubStatus): void {
      if (status === next) return;
      status = next;
      for (const listener of [...listeners]) listener(next);
    },
    onChange(listener: (status: PubSubStatus) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function createDeskLink(options: {
  readonly numberOf: (topic: Topic) => string;
  readonly answersLooks: boolean;
  readonly returnWithinMs: number;
}): DeskLink {
  const handlers = new Map<Topic, (data: unknown) => void>();
  const looks: Look[] = [];
  const status = createStatus();
  let link: OpenLink | null = null;
  const readNumbers = (topics: Iterable<Topic>): void => {
    for (const topic of topics)
      link?.positions.set(topic, options.numberOf(topic));
  };
  const look = async (how: Look): Promise<boolean> => {
    looks.push(how);
    readNumbers(handlers.keys());
    return link !== null;
  };
  return {
    looks,
    open: () => {
      const { returnWithinMs } = options;
      link = { positions: new Map(), returnWithinMs };
      readNumbers(handlers.keys());
      status.show('connected');
    },
    lose: () => {
      link = null;
      status.show('down');
    },
    deliver: (topic, message) => {
      if (link !== null) handlers.get(topic)?.(message);
    },
    pubsub: {
      publish: async () => undefined,
      subscribe: (topic, handler) => {
        handlers.set(topic, handler);
        readNumbers([topic]);
        return () => {
          handlers.delete(topic);
          link?.positions.delete(topic);
        };
      },
      status: status.current,
      connection: () => link,
      ...(options.answersLooks ? { look } : {}),
      onStatus: status.onChange,
      close: () => undefined,
    },
  };
}
