import type { Timers } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { EndpointId } from '@platform/test-runtime-shared/network-state';
import type { SeededRng } from '@platform/uuid-shared/seeded-rng';
import { corruptUnknownPayload } from './corruption-faults';
import type { EdgeFaultController } from './edge-faults';
import type { SyncNetwork } from './network';
import type { OfflineBuffers } from './pubsub-bridge-resend';
import { createOfflineBuffers } from './pubsub-bridge-resend';
import type { LookWire, Positions, PubSubPeer, SeenWire } from './pubsub-peer';
import { createPeerPubSub, createPlacedPeer } from './pubsub-peer';
import { isWireRecord } from './wire-record';

type PubWire = {
  readonly kind: 'pubsub';
  readonly topic: Topic;
  readonly data: unknown;
  readonly source: EndpointId;
};

type DeliverWire = {
  readonly kind: 'pubsub-deliver';
  readonly topic: Topic;
  readonly data: unknown;
};

function isPubWire(value: unknown): value is PubWire {
  if (value === null || typeof value !== 'object') return false;
  return (
    'kind' in value &&
    value.kind === 'pubsub' &&
    'topic' in value &&
    typeof value.topic === 'string'
  );
}

function isLookWire(value: unknown): value is LookWire {
  return isWireRecord(value) && value['kind'] === 'pubsub-look';
}

type ReadPositions = (topics: readonly Topic[]) => Promise<Positions>;

export type HarnessPubSubBroker = {
  readonly createPubSub: (
    clientEndpointId: EndpointId,
    timers?: Timers
  ) => PubSub;
  readonly placeFrom: (read: ReadPositions) => void;
  readonly subscribedTopics: (clientEndpointId: EndpointId) => readonly Topic[];
  readonly dispose: () => void;
};

export type CreateHarnessPubSubBrokerArgs = {
  readonly network: SyncNetwork;
  readonly brokerId: EndpointId;
  readonly faults?: EdgeFaultController;
  readonly rng?: SeededRng;
  readonly liveResendOnReconnect?: boolean;
};

function deliverTo(args: {
  readonly network: SyncNetwork;
  readonly brokerId: EndpointId;
  readonly endpointId: EndpointId;
  readonly topic: Topic;
  readonly data: unknown;
}): void {
  args.network.send(args.brokerId, args.endpointId, {
    kind: 'pubsub-deliver',
    topic: args.topic,
    data: args.data,
  } satisfies DeliverWire);
}

function wireDataForDelivery(args: {
  readonly faults?: EdgeFaultController;
  readonly rng?: SeededRng;
  readonly topic: Topic;
  readonly data: unknown;
}): unknown | null {
  if (args.faults?.shouldDropTopic(args.topic)) return null;
  const corruption = args.faults?.takePubsubCorruption(args.topic);
  if (corruption !== undefined && args.rng !== undefined) {
    return corruptUnknownPayload(args.data, corruption, args.rng);
  }
  return args.data;
}

function fanoutPublish(args: {
  readonly peers: Map<EndpointId, PubSubPeer>;
  readonly buffers: OfflineBuffers;
  readonly network: SyncNetwork;
  readonly brokerId: EndpointId;
  readonly faults?: EdgeFaultController;
  readonly rng?: SeededRng;
  readonly wire: PubWire;
}): void {
  const { peers, buffers, network, brokerId, wire, faults, rng } = args;
  const data = wireDataForDelivery({
    ...(faults !== undefined ? { faults } : {}),
    ...(rng !== undefined ? { rng } : {}),
    topic: wire.topic,
    data: wire.data,
  });
  if (data === null) return;
  const dupes = 1 + (faults?.duplicatePublishCount() ?? 0);
  for (const peer of peers.values()) {
    if (peer.closed || peer.endpointId === wire.source) continue;
    if (peer.handlers.has(wire.topic)) {
      for (let i = 0; i < dupes; i += 1) {
        deliverTo({
          network,
          brokerId,
          endpointId: peer.endpointId,
          topic: wire.topic,
          data,
        });
      }
      continue;
    }
    buffers.bufferSoftOffline(peer, wire.topic, data);
  }
  buffers.bufferHardOffline(wire.source, peers, wire.topic, data);
}

function createBrokerPeer(args: {
  readonly network: SyncNetwork;
  readonly brokerId: EndpointId;
  readonly clientEndpointId: EndpointId;
  readonly peers: Map<EndpointId, PubSubPeer>;
  readonly buffers: OfflineBuffers;
  readonly timers: Timers | undefined;
}): PubSub {
  const { clientEndpointId, buffers, timers } = args;
  const peer = {
    network: args.network,
    brokerId: args.brokerId,
    clientEndpointId,
    peers: args.peers,
    onClose: (topics: readonly Topic[]) => {
      buffers.onPeerClose(clientEndpointId, topics);
    },
    onSubscribe: (topic: Topic) => {
      buffers.flushOnSubscribe(clientEndpointId, topic, (t, data) => {
        deliverTo({
          network: args.network,
          brokerId: args.brokerId,
          endpointId: clientEndpointId,
          topic: t,
          data,
        });
      });
    },
  };
  return timers === undefined
    ? createPeerPubSub(peer)
    : createPlacedPeer(peer, timers);
}

async function answerLook(
  { network, brokerId }: CreateHarnessPubSubBrokerArgs,
  read: ReadPositions,
  { look, source, topics }: LookWire
): Promise<void> {
  const positions = await read(topics).catch(() => ({}));
  network.send(brokerId, source, {
    kind: 'pubsub-seen',
    look,
    positions,
  } satisfies SeenWire);
}

export function createHarnessPubSubBroker(
  args: CreateHarnessPubSubBrokerArgs
): HarnessPubSubBroker {
  const peers = new Map<EndpointId, PubSubPeer>();
  const buffers = createOfflineBuffers(args.liveResendOnReconnect === true);
  let read: ReadPositions = async () => ({});

  args.network.register(args.brokerId, (payload) => {
    if (isLookWire(payload)) void answerLook(args, read, payload);
    if (!isPubWire(payload)) return;
    fanoutPublish({
      peers,
      buffers,
      network: args.network,
      brokerId: args.brokerId,
      wire: payload,
      ...(args.faults !== undefined ? { faults: args.faults } : {}),
      ...(args.rng !== undefined ? { rng: args.rng } : {}),
    });
  });

  return {
    placeFrom: (next) => {
      read = next;
    },
    createPubSub: (clientEndpointId, timers) =>
      createBrokerPeer({
        network: args.network,
        brokerId: args.brokerId,
        clientEndpointId,
        peers,
        buffers,
        timers,
      }),
    subscribedTopics: (clientEndpointId) => {
      const peer = peers.get(clientEndpointId);
      if (peer === undefined || peer.closed) return [];
      return [...peer.handlers.keys()].sort();
    },
    dispose() {
      for (const peer of [...peers.values()]) {
        peer.closed = true;
        args.network.unregister(peer.endpointId);
      }
      peers.clear();
      buffers.clear();
      args.network.unregister(args.brokerId);
    },
  };
}
