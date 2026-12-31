import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import type { LocalSoloSpaces } from './local-solo-spaces';

type GatedTransportState = {
  inner: ClientTransport | null;
  connecting: Promise<void> | null;
  destroyed: boolean;
  readonly messageListeners: Set<(raw: unknown) => void>;
  readonly handlerListeners: Set<ClientTransportHandlers>;
  readonly cleanups: (() => void)[];
};

function attachInnerListeners(
  state: GatedTransportState,
  created: ClientTransport
): void {
  for (const listener of state.messageListeners) {
    state.cleanups.push(created.subscribe(listener));
  }
  for (const handler of state.handlerListeners) {
    state.cleanups.push(created.onHandlers(handler));
  }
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
      attachInnerListeners(state, created);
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
): ClientTransport {
  const state: GatedTransportState = {
    inner: null,
    connecting: null,
    destroyed: false,
    messageListeners: new Set(),
    handlerListeners: new Set(),
    cleanups: [],
  };
  const connect = () => connectGated(state, openInner, soloSpaces, spaceId);
  return {
    get isConnected() {
      return state.inner?.isConnected ?? false;
    },
    connect,
    sendJson: (payload) => state.inner?.sendJson(payload),
    subscribe: (handler) => {
      if (state.inner !== null) return state.inner.subscribe(handler);
      state.messageListeners.add(handler);
      return () => {
        state.messageListeners.delete(handler);
      };
    },
    onHandlers: (handlers) => {
      if (state.inner !== null) return state.inner.onHandlers(handlers);
      state.handlerListeners.add(handlers);
      return () => {
        state.handlerListeners.delete(handlers);
      };
    },
    destroy: () => {
      state.destroyed = true;
      for (const stop of state.cleanups.splice(0)) stop();
      state.messageListeners.clear();
      state.handlerListeners.clear();
      state.inner?.destroy();
    },
    probeLiveness: () => {
      state.inner?.probeLiveness?.();
    },
    reconnect: () => {
      if (state.inner !== null) state.inner.reconnect?.();
      else void connect().catch(() => undefined);
    },
  };
}
