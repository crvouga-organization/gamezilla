import { RoomClient } from '@platform/room-client/room-client';
import { createTimerScheduleStack } from '@platform/room-shared/timer-schedule-stack';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import {
  actorOf,
  closeFromServer,
  connectSlotTransport,
  dropConnection,
  keepConnection,
  reopenConnection,
  watchSlotConnection,
} from './client-connections';
import { buildClientStateView } from './client-state-view';
import { scheduledDispatchSink } from './command-views';
import type { RoomHarnessClient, RoomHarnessNode } from './handles';
import type { HarnessLoopbackRoomTransport } from './loopback-transport';
import type { RoomKernel } from './room-kernel';
import type { RoomHarnessClientSlot } from './wait-for-idle';
import { drainRoomHarness } from './wait-for-idle';

function drainKernel<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>): Promise<void> {
  return drainRoomHarness({
    seed: k.seed,
    now: () => k.clock.now(),
    network: k.network,
    scheduler: k.scheduler,
    serverQueue: k.serverQueue,
    clients: k.slots,
    carryOnAfterMs: k.carryOnAfterMs,
  });
}

function refusesConnections<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>): boolean {
  return k.delivery === 'socket' && k.serverCrashed;
}

export async function attachClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  opts?: { readonly wipeStorage?: boolean }
): Promise<void> {
  if (slot.room !== null) return;
  if (opts?.wipeStorage === true) {
    slot.clientStorage = k.openClientStorage(actorOf(slot));
  }
  slot.crashed = false;
  const connectionId = `conn-${slot.key}-${k.createId()}`;
  slot.connectionId = connectionId;
  const transport = connectSlotTransport(k, slot, connectionId);
  const { room, dispose } = await openSlotRoom(k, slot, transport);
  slot.transport = transport;
  slot.room = room;
  slot.scheduleDispose = dispose;
  if (refusesConnections(k)) closeFromServer(k, slot);
  await drainKernel(k);
}

async function openSlotRoom<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  transport: HarnessLoopbackRoomTransport<S, C, E>
): Promise<{
  readonly room: RoomClient<S, C, E, string>;
  readonly dispose: () => void;
}> {
  if (k.openClient !== undefined) {
    const room = await k.openClient({
      topic: k.topic,
      actor: actorOf(slot),
      storage: slot.clientStorage,
      transport,
      clock: k.clock,
      timers: k.timers,
      createId: k.createId,
    });
    return { room, dispose: () => undefined };
  }
  const clientSchedule = createTimerScheduleStack({
    clock: k.clock,
    timers: k.timers,
    createId: k.createId,
    topic: k.topic,
  });
  const room = await RoomClient.open<S, C, E, string>({
    topic: k.topic,
    module: {
      ...k.module,
      decide: (state, command, identity) =>
        k.module.decide(
          state,
          { ...command, clientId: slot.clientId },
          identity
        ),
    },
    storage: slot.clientStorage,
    transport,
    identity: slot.identity,
    clock: k.clock,
    timers: k.timers,
    createId: k.createId,
    effectHandlers: [clientSchedule.handler],
  });
  const sink = scheduledDispatchSink(room);
  clientSchedule.bindInject((cmd) => {
    sink.command(cmd.payload);
  });
  return { room, dispose: clientSchedule.dispose };
}

export async function softDisconnectClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): Promise<void> {
  const transport = slot.transport;
  if (transport === null || slot.room === null) return;
  slot.stopWatching?.();
  dropConnection(k, slot, transport);
  slot.room.state.read();
  await drainKernel(k);
}

export async function softReconnectClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): Promise<void> {
  if (slot.crashed) {
    await restartClient(k, slot);
    return;
  }
  if (slot.room === null || slot.transport === null) {
    await attachClient(k, slot);
    return;
  }
  if (refusesConnections(k)) return;
  const transport = slot.transport;
  reopenConnection(k, slot, transport);
  watchSlotConnection(k, slot, transport);
  transport.softReconnect();
  await drainKernel(k);
}

function isRunning<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(slot: RoomHarnessClientSlot<S, C, E>): boolean {
  return !slot.crashed && slot.room !== null && slot.transport !== null;
}

export async function rejoinRestartedServer<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>): Promise<void> {
  const slots = [...k.slots.values()];
  for (const slot of slots) if (isRunning(slot)) keepConnection(k, slot);
  for (const slot of slots)
    if (isRunning(slot) && slot.connectionId.length === 0)
      await softReconnectClient(k, slot);
}

async function takeOverClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): Promise<void> {
  if (slot.crashed || slot.room === null || slot.transport === null) {
    await attachClient(k, slot);
    return;
  }
  if (refusesConnections(k)) return;
  const transport = slot.transport;
  if (slot.connectionId.length > 0) {
    k.server.detach(slot.connectionId);
  }
  reopenConnection(k, slot, transport);
  watchSlotConnection(k, slot, transport);
  if (transport.isConnected) transport.softDisconnect();
  transport.softReconnect();
  await drainKernel(k);
}

export function crashClientSync<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): void {
  if (slot.crashed && slot.room === null) return;
  const room = slot.room;
  const transport = slot.transport;
  const connectionId = slot.connectionId;
  slot.scheduleDispose?.();
  delete slot.scheduleDispose;
  slot.stopWatching?.();
  slot.room = null;
  slot.transport = null;
  slot.connectionId = '';
  slot.crashed = true;
  room?.close();
  transport?.destroy();
  k.network.unregisterClient(slot.key);
  if (connectionId.length > 0) {
    k.server.detach(connectionId);
  }
}

async function crashClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): Promise<void> {
  crashClientSync(k, slot);
  await drainKernel(k);
}

export async function restartClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>,
  opts?: { readonly wipeStorage?: boolean }
): Promise<void> {
  if (slot.room !== null) {
    await crashClient(k, slot);
  }
  await attachClient(k, slot, opts);
}

async function clearClientLocalData<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): Promise<void> {
  const wasConnected = slot.room !== null && !slot.crashed;
  if (slot.room !== null) {
    await crashClient(k, slot);
  }
  const prior = slot.clientStorage;
  slot.clientStorage = k.openClientStorage(actorOf(slot));
  if (slot.clientStorage !== prior)
    k.boundary.faultFired('clearLocalData', [slot.key]);
  if (wasConnected || slot.crashed) {
    await attachClient(k, slot);
  }
}

export async function destroyClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, slot: RoomHarnessClientSlot<S, C, E>): Promise<void> {
  const room = slot.room;
  const transport = slot.transport;
  const connectionId = slot.connectionId;
  slot.scheduleDispose?.();
  delete slot.scheduleDispose;
  slot.stopWatching?.();
  slot.room = null;
  slot.transport = null;
  slot.crashed = true;
  room?.close();
  transport?.destroy();
  k.network.unregisterClient(slot.key);
  if (connectionId.length > 0) {
    k.server.detach(connectionId);
  }
  await drainKernel(k);
}

function buildClientWireView<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>
): Pick<
  RoomHarnessClient<S, C, E>,
  'dispatch' | 'disconnect' | 'connect' | 'injectToServer' | 'injectFromServer'
> {
  return {
    dispatch: (payload) => {
      if (slot.room === null) {
        throw new Error(`dispatch: client ${slot.key} is disconnected`);
      }
      slot.room.command(payload);
    },
    disconnect: async () => {
      await softDisconnectClient(k, slot);
    },
    connect: async () => {
      await softReconnectClient(k, slot);
    },
    injectToServer: (raw, opts) => {
      if (slot.transport === null) {
        throw new Error(`injectToServer: client ${slot.key} has no transport`);
      }
      slot.transport.injectToServer(raw, opts);
    },
    injectFromServer: (raw) => {
      if (slot.transport === null) {
        throw new Error(
          `injectFromServer: client ${slot.key} has no transport`
        );
      }
      slot.transport.injectFromServer(raw);
    },
  };
}

export function buildRoomHarnessClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  slot: RoomHarnessClientSlot<S, C, E>
): RoomHarnessClient<S, C, E> {
  return {
    ...buildClientStateView(k, slot),
    ...buildClientWireView(k, slot),
  };
}

export function buildRoomHarnessNode<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, key: string): RoomHarnessNode {
  return {
    now: () => k.clock.now(),
    disconnect: async () => {
      const slot = k.slots.get(key);
      if (slot === undefined) {
        throw new Error(`node.disconnect: unknown client ${key}`);
      }
      await softDisconnectClient(k, slot);
    },
    reconnect: async () => {
      const slot = k.slots.get(key);
      if (slot === undefined) {
        throw new Error(`node.reconnect: unknown client ${key}`);
      }
      await softReconnectClient(k, slot);
    },
    takeOver: async () => {
      const slot = k.slots.get(key);
      if (slot === undefined) {
        throw new Error(`node.takeOver: unknown client ${key}`);
      }
      await takeOverClient(k, slot);
    },
    closeFromServer: () => {
      const slot = k.slots.get(key);
      if (slot === undefined) {
        throw new Error(`node.closeFromServer: unknown client ${key}`);
      }
      closeFromServer(k, slot);
    },
    crash: async () => {
      const slot = k.slots.get(key);
      if (slot === undefined) {
        throw new Error(`node.crash: unknown client ${key}`);
      }
      await crashClient(k, slot);
    },
    restart: async (opts) => {
      const slot = k.slots.get(key);
      if (slot === undefined) {
        throw new Error(`node.restart: unknown client ${key}`);
      }
      await restartClient(k, slot, opts);
    },
    clearLocalData: async () => {
      const slot = k.slots.get(key);
      if (slot === undefined) {
        throw new Error(`node.clearLocalData: unknown client ${key}`);
      }
      await clearClientLocalData(k, slot);
    },
  };
}
