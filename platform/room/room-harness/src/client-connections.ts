import type {
  RoomActor,
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { watchConnection } from './connection-watch';
import { HarnessLoopbackRoomTransport } from './loopback-transport';
import type { RoomKernel } from './room-kernel';
import type { RoomHarnessClientSlot } from './wait-for-idle';

export function actorOf(slot: {
  readonly identity: string;
  readonly clientId: string;
}): RoomActor {
  return { id: slot.identity, clientId: slot.clientId };
}

function unregisterActorPeers<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): void {
  for (const id of k.server.connectionIdsForActor(
    slot.identity,
    slot.clientId
  )) {
    k.server.detach(id);
  }
}

function serverCloseFor<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  transport: HarnessLoopbackRoomTransport<S, C, E>,
  connectionId: string
): () => void {
  return () => {
    if (slot.connectionId === connectionId) {
      dropConnection(k, slot, transport);
      slot.noticeClosed?.();
    }
  };
}

function openConnection<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  transport: HarnessLoopbackRoomTransport<S, C, E>,
  connectionId: string
): void {
  k.network.registerClient(slot.key, (payload) => {
    transport.deliverToClientNow(payload);
  });
  unregisterActorPeers(k, slot);
  k.server.attach({
    id: connectionId,
    send: (msg) => {
      transport.enqueueFromServer(msg);
    },
    actor: actorOf(slot),
    grants: k.grantsFor(actorOf(slot)),
    close: serverCloseFor(k, slot, transport, connectionId),
  });
}

export function dropConnection<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  transport: HarnessLoopbackRoomTransport<S, C, E>
): void {
  const connectionId = slot.connectionId;
  transport.softDisconnect();
  if (connectionId.length === 0) return;
  k.server.detach(connectionId);
  slot.connectionId = '';
}

export function reopenConnection<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  transport: HarnessLoopbackRoomTransport<S, C, E>
): void {
  const connectionId = `conn-${slot.key}-${k.createId()}`;
  slot.connectionId = connectionId;
  transport.setConnectionId(connectionId);
  openConnection(k, slot, transport, connectionId);
}

export function keepConnection<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): void {
  const { transport } = slot;
  if (transport === null || slot.connectionId.length === 0) return;
  const connectionId = slot.connectionId;
  k.server.attach({
    id: connectionId,
    send: (msg) => {
      transport.enqueueFromServer(msg);
    },
    actor: actorOf(slot),
    grants: k.grantsFor(actorOf(slot)),
    close: serverCloseFor(k, slot, transport, connectionId),
    ...{ silent: true },
  });
}

export function watchSlotConnection<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  transport: HarnessLoopbackRoomTransport<S, C, E>
): void {
  slot.stopWatching?.();
  if (k.delivery !== 'socket') return;
  const watch = watchConnection({
    timers: k.timers,
    ping: () =>
      transport.sendJson({ v: WIRE_VERSION, kind: ROOM_WIRE_KIND.ping }),
    silentFor: (ms) => k.network.silentFor(slot.key, ms),
    reachable: () => !k.serverCrashed && k.network.reachable(slot.key),
    close: () => dropConnection(k, slot, transport),
    reopen: () => {
      reopenConnection(k, slot, transport);
      transport.softReconnect();
    },
  });
  slot.stopWatching = watch.stop;
  slot.noticeClosed = watch.closed;
}

export function closeFromServer<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): void {
  if (slot.transport === null || slot.connectionId.length === 0) return;
  dropConnection(k, slot, slot.transport);
  slot.noticeClosed?.();
}

export function connectSlotTransport<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  connectionId: string
): HarnessLoopbackRoomTransport<S, C, E> {
  const transport = new HarnessLoopbackRoomTransport<S, C, E>({
    getServer: () => k.server,
    connectionId,
    identity: slot.identity,
    clientKey: slot.key,
    network: k.network,
    serverQueue: k.serverQueue,
    boundary: k.boundary,
    onBoundaryCrash: (key) => {
      k.onBoundaryCrash?.(key);
    },
  });
  openConnection(k, slot, transport, connectionId);
  watchSlotConnection(k, slot, transport);
  return transport;
}
