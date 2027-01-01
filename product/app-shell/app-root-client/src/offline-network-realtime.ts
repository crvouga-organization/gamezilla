import type { PubSub, PubSubStatus } from '@platform/pubsub-shared/interface';
import { PubSubClosedError } from '@platform/pubsub-shared/pubsub-closed-error';
import type { Topic } from '@platform/pubsub-shared/topic';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import {
  type ServerDemand,
  serverAlwaysNeeded,
  whenServerNeeded,
} from '@platform/sync-engine-snapshots-client/server-demand';
import type { OfflineNetworkController } from './offline-network-controller';
import { offlineNetworkError } from './offline-network-http';

type Subscription = {
  readonly topic: Topic;
  readonly handler: (data: unknown) => void;
  detach: (() => void) | null;
};

type OfflinePubSubState = {
  readonly subscriptions: Set<Subscription>;
  readonly statusListeners: Set<(status: PubSubStatus) => void>;
  inner: PubSub | null;
  detachStatus: (() => void) | null;
  closed: boolean;
};

function notifyStatusListeners(
  state: OfflinePubSubState,
  status: PubSubStatus
): void {
  for (const listener of [...state.statusListeners]) listener(status);
}

function disconnectPubSub(state: OfflinePubSubState): void {
  if (state.inner === null) return;
  const live = state.inner;
  state.inner = null;
  state.detachStatus?.();
  state.detachStatus = null;
  for (const subscription of state.subscriptions) subscription.detach = null;
  live.close();
  notifyStatusListeners(state, 'down');
}

function connectPubSub(
  state: OfflinePubSubState,
  offline: OfflineNetworkController,
  open: () => PubSub | null
): PubSub | null {
  if (state.closed || offline.isOffline()) return null;
  if (state.inner !== null) return state.inner;
  const live = open();
  if (live === null) return null;
  state.inner = live;
  state.detachStatus = live.onStatus((status) =>
    notifyStatusListeners(state, status)
  );
  for (const subscription of state.subscriptions) {
    subscription.detach = live.subscribe(
      subscription.topic,
      subscription.handler
    );
  }
  notifyStatusListeners(state, live.status());
  return live;
}

function openState(initial: PubSub | undefined): OfflinePubSubState {
  const state: OfflinePubSubState = {
    subscriptions: new Set<Subscription>(),
    statusListeners: new Set<(status: PubSubStatus) => void>(),
    inner: initial ?? null,
    detachStatus: null,
    closed: false,
  };
  if (initial !== undefined)
    state.detachStatus = initial.onStatus((status) =>
      notifyStatusListeners(state, status)
    );
  return state;
}

export function createOfflinePubSub(
  offline: OfflineNetworkController,
  open: () => PubSub | null,
  initial?: PubSub
): PubSub {
  const state = openState(initial);
  const stopOffline = offline.subscribe((isOffline) => {
    if (isOffline) disconnectPubSub(state);
    else connectPubSub(state, offline, open);
  });
  return {
    get mux() {
      return state.closed || offline.isOffline() ? undefined : state.inner?.mux;
    },
    get liveRequest() {
      return state.closed || offline.isOffline()
        ? undefined
        : state.inner?.liveRequest;
    },
    async publish(topic, data) {
      if (state.closed) throw new PubSubClosedError();
      const live = connectPubSub(state, offline, open);
      if (live === null) throw offlineNetworkError();
      await live.publish(topic, data);
    },
    subscribe(topic, handler) {
      if (state.closed) throw new PubSubClosedError();
      const subscription: Subscription = { topic, handler, detach: null };
      state.subscriptions.add(subscription);
      const live = connectPubSub(state, offline, open);
      if (live !== null && subscription.detach === null) {
        subscription.detach = live.subscribe(topic, handler);
      }
      return () => {
        subscription.detach?.();
        state.subscriptions.delete(subscription);
      };
    },
    status: () =>
      state.closed || offline.isOffline()
        ? 'down'
        : (state.inner?.status() ?? 'down'),
    connection: () => state.inner?.connection?.() ?? null,
    look: async (how) => (await state.inner?.look?.(how)) ?? false,
    onStatus(listener) {
      if (state.closed) return () => undefined;
      state.statusListeners.add(listener);
      return () => state.statusListeners.delete(listener);
    },
    close() {
      if (state.closed) return;
      state.closed = true;
      stopOffline();
      disconnectPubSub(state);
      state.subscriptions.clear();
      state.statusListeners.clear();
    },
  };
}

function relayHandlers(
  handlers: ReadonlySet<ClientTransportHandlers>
): ClientTransportHandlers {
  return {
    onOpen: () => {
      for (const handler of [...handlers]) handler.onOpen?.();
    },
    onClose: () => {
      for (const handler of [...handlers]) handler.onClose?.();
    },
    onError: (error) => {
      for (const handler of [...handlers]) handler.onError?.(error);
    },
  };
}

type OfflineRoomState = {
  readonly frames: Set<(raw: unknown) => void>;
  readonly relay: ClientTransportHandlers;
  readonly demand: ServerDemand;
  inner: ClientTransport | null;
  wanted: boolean;
  waiting: boolean;
  destroyed: boolean;
};

function disconnectRoom(state: OfflineRoomState): void {
  if (state.inner === null) return;
  const live = state.inner;
  state.inner = null;
  live.destroy();
  state.relay.onClose?.();
}

function attachRoom(
  state: OfflineRoomState,
  open: () => ClientTransport
): ClientTransport {
  const live = open();
  live.subscribe((raw) => {
    for (const handler of [...state.frames]) handler(raw);
  });
  live.onHandlers({
    onOpen: () => state.relay.onOpen?.(),
    onClose: () => {
      if (state.inner !== live) return;
      state.relay.onClose?.();
    },
    onError: (error) => state.relay.onError?.(error),
  });
  state.inner = live;
  return live;
}

async function untilRoomNeedsServer(state: OfflineRoomState): Promise<void> {
  state.waiting = true;
  await whenServerNeeded(state.demand);
  state.waiting = false;
}

async function connectRoom(
  state: OfflineRoomState,
  offline: OfflineNetworkController,
  open: () => ClientTransport
): Promise<void> {
  if (state.destroyed) return;
  state.wanted = true;
  if (offline.isOffline()) throw offlineNetworkError();
  if (!state.demand.isNeeded()) {
    if (state.waiting) return;
    await untilRoomNeedsServer(state);
    if (state.destroyed || offline.isOffline()) return;
  }
  await Promise.resolve((state.inner ?? attachRoom(state, open)).connect());
}

export function createOfflineRoomTransport(
  offline: OfflineNetworkController,
  open: () => ClientTransport,
  demand: ServerDemand = serverAlwaysNeeded()
): ClientTransport {
  const handlers = new Set<ClientTransportHandlers>();
  const state: OfflineRoomState = {
    frames: new Set<(raw: unknown) => void>(),
    relay: relayHandlers(handlers),
    demand,
    inner: null,
    wanted: false,
    waiting: false,
    destroyed: false,
  };
  const stopOffline = offline.subscribe((isOffline) => {
    if (isOffline) disconnectRoom(state);
    else if (state.wanted && !state.destroyed) {
      void connectRoom(state, offline, open).catch((error: unknown) =>
        state.relay.onError?.(error)
      );
    }
  });
  return {
    get isConnected() {
      return !offline.isOffline() && (state.inner?.isConnected ?? false);
    },
    connect: () => connectRoom(state, offline, open),
    sendJson(payload) {
      if (offline.isOffline()) throw offlineNetworkError();
      state.inner?.sendJson(payload);
    },
    subscribe(handler) {
      state.frames.add(handler);
      return () => state.frames.delete(handler);
    },
    onHandlers(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    destroy() {
      if (state.destroyed) return;
      state.destroyed = true;
      state.wanted = false;
      stopOffline();
      state.frames.clear();
      handlers.clear();
      disconnectRoom(state);
    },
    probeLiveness() {
      if (!offline.isOffline()) state.inner?.probeLiveness?.();
    },
    reconnect() {
      if (!offline.isOffline()) state.inner?.reconnect?.();
    },
  };
}
