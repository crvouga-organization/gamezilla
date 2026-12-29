import type { Timers } from '@platform/clock-shared/types';
import {
  createPlacedPubSub,
  type ReadPositions,
} from '@platform/pubsub-contract-harness/placed-pubsub';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { PushMessageLog, WorldPush } from './result-world';

const SETTLE_TURNS = 400;

export async function settleTurns(): Promise<void> {
  for (let turn = 0; turn < SETTLE_TURNS; turn += 1) await Promise.resolve();
}

type Subscriber = {
  readonly topic: Topic;
  readonly handler: (data: unknown) => void;
};

export function createPushFabric() {
  const subscribers = new Set<Subscriber>();
  const log: PushMessageLog[] = [];
  const clientPubSub = (timers: Timers, read: ReadPositions): PubSub =>
    createPlacedPubSub({
      timers,
      read,
      inner: {
        publish: async () => undefined,
        subscribe: (topic, handler) => {
          const entry = { topic, handler };
          subscribers.add(entry);
          return () => subscribers.delete(entry);
        },
        status: () => 'connected',
        onStatus: () => () => undefined,
        close: () => undefined,
      },
    });
  const serverPubSub: PubSub = {
    publish: async (topic, data) => {
      log.push({ topic, data });
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  const deliverOne = async (message: PushMessageLog): Promise<void> => {
    for (const entry of [...subscribers])
      if (entry.topic === message.topic) entry.handler(message.data);
    await settleTurns();
  };
  const push: WorldPush = {
    log: () => log,
    deliver: async (indexes) => {
      const chosen = indexes ?? log.map((_, index) => index);
      for (const index of chosen) {
        const message = log[index];
        if (message !== undefined) await deliverOne(message);
      }
    },
    deliverTwice: async (index) => {
      const message = log[index];
      if (message === undefined) return;
      await deliverOne(message);
      await deliverOne(message);
    },
    clearLog: () => {
      log.length = 0;
    },
  };
  return { clientPubSub, serverPubSub, push };
}
