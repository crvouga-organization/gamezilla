import type { Timers } from '@platform/clock-shared/types';
import { createPlacedPubSub } from '@platform/pubsub-contract-harness/placed-pubsub';
import type { PubSub, PubSubStatus } from '@platform/pubsub-shared/interface';
import { PubSubClosedError } from '@platform/pubsub-shared/pubsub-closed-error';
import type { Topic } from '@platform/pubsub-shared/topic';
import { assertValidTopic } from '@platform/pubsub-shared/topic';
import type { EndpointId } from '@platform/test-runtime-shared/network-state';
import type { SyncNetwork } from './network';
import { isWireRecord } from './wire-record';

type PeerHandler = (data: unknown) => void;

export type PubSubPeer = {
  readonly endpointId: EndpointId;
  readonly handlers: Map<Topic, Set<PeerHandler>>;
  readonly interestedTopics: Set<Topic>;
  status: PubSubStatus;
  readonly statusListeners: Set<(s: PubSubStatus) => void>;
  closed: boolean;
};

type DeliverWire = {
  readonly kind: 'pubsub-deliver';
  readonly topic: Topic;
  readonly data: unknown;
};

type PubWire = {
  readonly kind: 'pubsub';
  readonly topic: Topic;
  readonly data: unknown;
  readonly source: EndpointId;
};

export type Positions = Readonly<Record<Topic, string>>;

export type LookWire = {
  readonly kind: 'pubsub-look';
  readonly look: object;
  readonly topics: readonly Topic[];
  readonly source: EndpointId;
};

export type SeenWire = {
  readonly kind: 'pubsub-seen';
  readonly look: object;
  readonly positions: Positions;
};

const LOOK_ANSWERED_WITHIN_MS = 2_000;

function isDeliverWire(value: unknown): value is DeliverWire {
  return (
    isWireRecord(value) &&
    value['kind'] === 'pubsub-deliver' &&
    typeof value['topic'] === 'string'
  );
}

function isSeenWire(value: unknown): value is SeenWire {
  return isWireRecord(value) && value['kind'] === 'pubsub-seen';
}

export type CreatePeerPubSubArgs = {
  readonly network: SyncNetwork;
  readonly brokerId: EndpointId;
  readonly clientEndpointId: EndpointId;
  readonly peers: Map<EndpointId, PubSubPeer>;
  readonly onClose?: (topics: readonly Topic[]) => void;
  readonly onSubscribe?: (topic: Topic) => void;
};

function handlersFor(peer: PubSubPeer, topic: Topic): Set<PeerHandler> {
  const existing = peer.handlers.get(topic);
  if (existing !== undefined) return existing;
  const created = new Set<PeerHandler>();
  peer.handlers.set(topic, created);
  return created;
}

type Looks = Map<object, (positions: Positions | null) => void>;

function registerPeerDelivery(
  args: CreatePeerPubSubArgs,
  peer: PubSubPeer,
  looks: Looks
): void {
  args.network.register(args.clientEndpointId, (payload) => {
    if (isSeenWire(payload)) looks.get(payload.look)?.(payload.positions);
    if (!isDeliverWire(payload)) return;
    const set = peer.handlers.get(payload.topic);
    if (set === undefined) return;
    for (const h of [...set]) h(payload.data);
  });
}

function closePeer(
  args: CreatePeerPubSubArgs,
  peer: PubSubPeer,
  interestedTopics: Set<Topic>
): void {
  const topics = [...interestedTopics];
  interestedTopics.clear();
  peer.closed = true;
  peer.handlers.clear();
  args.peers.delete(args.clientEndpointId);
  args.network.unregister(args.clientEndpointId);
  peer.status = 'down';
  for (const l of [...peer.statusListeners]) l('down');
  peer.statusListeners.clear();
  args.onClose?.(topics);
}

function lookThrough(
  args: CreatePeerPubSubArgs,
  timers: Timers,
  looks: Looks
): (topics: readonly Topic[]) => Promise<Positions | null> {
  return async (topics) => {
    const look = {};
    const { promise, resolve } = Promise.withResolvers<Positions | null>();
    looks.set(look, resolve);
    const timer = timers.setTimeout(
      () => resolve(null),
      LOOK_ANSWERED_WITHIN_MS
    );
    args.network.send(args.clientEndpointId, args.brokerId, {
      kind: 'pubsub-look',
      look,
      topics,
      source: args.clientEndpointId,
    } satisfies LookWire);
    try {
      return await promise;
    } finally {
      looks.delete(look);
      timers.clearTimeout(timer);
    }
  };
}

export function createPlacedPeer(
  args: CreatePeerPubSubArgs,
  timers: Timers
): PubSub {
  const looks: Looks = new Map();
  return createPlacedPubSub({
    inner: createPeerPubSub(args, looks),
    timers,
    read: lookThrough(args, timers, looks),
  });
}

export function createPeerPubSub(
  args: CreatePeerPubSubArgs,
  looks: Looks = new Map()
): PubSub {
  const interestedTopics = new Set<Topic>();
  const peer: PubSubPeer = {
    endpointId: args.clientEndpointId,
    handlers: new Map(),
    interestedTopics,
    status: 'connected',
    statusListeners: new Set(),
    closed: false,
  };
  args.peers.set(args.clientEndpointId, peer);
  registerPeerDelivery(args, peer, looks);

  const assertOpen = (): void => {
    if (peer.closed) throw new PubSubClosedError();
  };

  return {
    async publish(topic, data) {
      assertOpen();
      assertValidTopic(topic);
      args.network.send(args.clientEndpointId, args.brokerId, {
        kind: 'pubsub',
        topic,
        data,
        source: args.clientEndpointId,
      } satisfies PubWire);
    },
    subscribe(topic, handler) {
      assertOpen();
      assertValidTopic(topic);
      interestedTopics.add(topic);
      const set = handlersFor(peer, topic);
      set.add(handler);
      args.onSubscribe?.(topic);
      return () => {
        set.delete(handler);
        if (set.size === 0) peer.handlers.delete(topic);
      };
    },
    status: () => peer.status,
    onStatus(listener) {
      peer.statusListeners.add(listener);
      return () => {
        peer.statusListeners.delete(listener);
      };
    },
    close() {
      if (peer.closed) return;
      closePeer(args, peer, interestedTopics);
    },
  };
}
