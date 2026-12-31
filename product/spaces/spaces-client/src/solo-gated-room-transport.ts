import type { ClientTransport } from '@platform/room-shared/transport';
import type { LocalSoloSpaces } from './local-solo-spaces';

type Listener = {
  readonly attach: (inner: ClientTransport) => () => void;
  detach: (() => void) | null;
};

type GatedTransportState = {
  inner: ClientTransport | null;
  connecting: Promise<void> | null;
  destroyed: boolean;
  readonly listeners: Set<Listener>;
};

function listen(
  state: GatedTransportState,
  attach: (inner: ClientTransport) => () => void
): () => void {
  const listener: Listener = { attach, detach: null };
  if (state.inner !== null) listener.detach = attach(state.inner);
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
    listener.detach?.();
    listener.detach = null;
  };
}

function connectGated(
  state: GatedTransportState,
  openInner: () => ClientTransport,
  soloSpaces: LocalSoloSpaces,
  spaceId: string
): Promise<void> {
  if (state.destroyed) return Promise.resolve();
  if (state.inner !== null) return Promise.resolve(state.inner.connect());
  state.connecting ??= soloSpaces
    .waitUntilPromoted(spaceId)
    .then((outcome) => {
      if (state.destroyed || outcome === 'removed') return;
      const created = openInner();
      state.inner = created;
      for (const listener of state.listeners)
        listener.detach = listener.attach(created);
      return created.connect();
    })
    .finally(() => {
      state.connecting = null;
    });
  return state.connecting;
}

export function createSoloGatedRoomTransport(
  openInner: () => ClientTransport,
  soloSpaces: LocalSoloSpaces,
  spaceId: string
): Required<ClientTransport> {
  const state: GatedTransportState = {
    inner: null,
    connecting: null,
    destroyed: false,
    listeners: new Set(),
  };
  const connect = () => connectGated(state, openInner, soloSpaces, spaceId);
  return {
    get isConnected() {
      return state.inner?.isConnected ?? false;
    },
    connect,
    sendJson: (payload) => state.inner?.sendJson(payload),
    sendWaiting: () => state.inner?.sendWaiting?.(),
    subscribe: (handler) => listen(state, (inner) => inner.subscribe(handler)),
    onHandlers: (handlers) =>
      listen(state, (inner) => inner.onHandlers(handlers)),
    destroy: () => {
      state.destroyed = true;
      for (const listener of state.listeners) listener.detach?.();
      state.listeners.clear();
      state.inner?.destroy();
    },
    probeLiveness: () => {
      state.inner?.probeLiveness?.();
    },
    sendWaiting: () => {
      state.inner?.sendWaiting?.();
    },
    reconnect: () => {
      if (state.inner !== null) state.inner.reconnect?.();
      else void connect().catch(() => undefined);
    },
  };
}
