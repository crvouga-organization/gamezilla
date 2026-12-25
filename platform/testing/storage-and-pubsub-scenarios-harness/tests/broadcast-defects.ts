import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { BROADCAST_TARGET, broadcastTarget } from '../src/broadcast-target';
import type { BroadcastParts, Client } from '../src/invited-people';
import { TOPICS } from '../src/invited-people';

type Changed = (pubsub: Client) => Partial<Client>;

const withClient = (changed: Changed): BroadcastParts => ({
  clientOf: (pubsub) => ({
    publish: (topic, data) => pubsub.publish(topic, data),
    subscribe: (topic, handler) => pubsub.subscribe(topic, handler),
    status: () => pubsub.status(),
    connection: () => pubsub.connection?.() ?? null,
    onStatus: (listener) => pubsub.onStatus(listener),
    close: () => pubsub.close(),
    ...changed(pubsub),
  }),
});

const letsEverybodyIn: BroadcastParts = { guestsOf: () => TOPICS };

const keepsHearingAfterLeaving = withClient((pubsub) => ({
  subscribe: (topic, handler) => {
    pubsub.subscribe(topic, handler);
    return () => undefined;
  },
}));

const handsOverInPairs = withClient((pubsub) => ({
  subscribe: (topic, handler) => {
    const waiting: unknown[] = [];
    return pubsub.subscribe(topic, (data) => {
      waiting.unshift(data);
      if (waiting.length === 2)
        for (const message of waiting.splice(0)) handler(message);
    });
  },
}));

const saysConnectedTooEarly = withClient((pubsub) => ({
  status: () => (pubsub.status() === 'down' ? 'down' : 'connected'),
}));

const neverLooksAfterItsConnection: BroadcastParts = {
  options: { keepaliveMs: 1_000_000_000 },
};

const waitsForAnAnswerThatWasLost: BroadcastParts = {
  publisherOf: (publisher) => ({
    ...publisher,
    publish: (topic, data) =>
      publisher
        .publish(topic, data)
        .catch(() => Promise.withResolvers<void>().promise),
  }),
};

const defect = (
  name: string,
  breaks: string,
  parts: BroadcastParts
): KnownDefect => ({
  name,
  breaks: `broadcast.${breaks}`,
  faulty: broadcastTarget(`infrastructure/broadcast@${name}`, parts),
  correct: BROADCAST_TARGET,
});

export const BROADCAST_DEFECTS: readonly KnownDefect[] = [
  defect('lets-everybody-in', 'only-guests-hear-a-topic', letsEverybodyIn),
  defect(
    'keeps-hearing-after-leaving',
    'a-message-is-heard-once-where-it-was-said',
    keepsHearingAfterLeaving
  ),
  defect('hands-over-in-pairs', 'messages-keep-their-order', handsOverInPairs),
  defect(
    'says-connected-too-early',
    'connected-means-nothing-is-missed',
    saysConnectedTooEarly
  ),
  defect(
    'never-looks-after-its-connection',
    'everybody-comes-back',
    neverLooksAfterItsConnection
  ),
  defect(
    'waits-for-an-answer-that-was-lost',
    'a-publish-always-ends',
    waitsForAnAnswerThatWasLost
  ),
];
