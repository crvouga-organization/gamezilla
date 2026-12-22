import type { NetworkFaults } from '@pkgs/harness-root-shared-ts/network-state';
import { asSeededRng } from '@pkgs/harness-root-shared-ts/rng';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { InMemoryClientStorage } from '@pkgs/room-adapter-memory-shared-ts/client-storage';
import { InMemoryRoomStorage } from '@pkgs/room-adapter-memory-shared-ts/room-storage';
import type { RoomServer } from '@pkgs/room-root-server-ts/room-server';
import { NO_GRANTS } from '@pkgs/room-root-shared-ts/room-server-types';
import { createTimerScheduleStack } from '@pkgs/room-root-shared-ts/timer-schedule-stack';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import type {
  OpenRoomHarnessArgs,
  RoomHarnessRuntime,
  RoomHarnessRuntimeDeps,
} from './api';
import { actorOf } from './client-connections';
import {
  attachClient,
  buildRoomHarnessClient,
  crashClientSync,
  destroyClient,
  restartClient,
  softDisconnectClient,
  softReconnectClient,
} from './clients';
import { createRoomEdgeFaultController } from './edge-faults';
import { assembleRoomHarnessRuntime } from './facade';
import type { RoomHarnessClient } from './handles';
import { checkRoomInvariants } from './invariants';
import type { BoundSchedule } from './kit-server';
import { bindScheduleInjectFor, createKitServer } from './kit-server';
import type { HarnessRoomNetwork, RoomDelivery } from './network';
import { MILD_ROOM_FAULTS, wrapRoomNetwork } from './network';
import type { RoomKernel } from './room-kernel';
import { SerialQueue } from './serial-queue';
import type { RoomHarnessClientSlot } from './wait-for-idle';
import {
  checkRoomConverged,
  drainRoomHarness,
  foldServerDomainState,
  recoverAllRoom,
  serverDomainHash,
} from './wait-for-idle';

type KernelBootArgs<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
> = OpenRoomHarnessArgs<S, C, E>;

function tripScheduleWakeCrashes<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>): void {
  for (const slot of k.slots.values()) {
    if (k.boundary.takeCrash(slot.key, 'onNextScheduleWake')) {
      k.onBoundaryCrash?.(slot.key);
    }
  }
}

function resolveKitPorts(args: {
  readonly session: Session;
  readonly mildFaults?: boolean;
  readonly delivery: RoomDelivery;
  readonly healthyNetwork?: NetworkFaults;
}): {
  readonly deps: RoomHarnessRuntimeDeps;
  readonly network: HarnessRoomNetwork;
} {
  const { session, mildFaults, delivery, healthyNetwork } = args;
  const node = session.fork('server');
  const rng = asSeededRng(node.ports.rng);
  const scheduler = session.scheduler.underlying;
  return {
    deps: {
      seed: rng.seed,
      clock: session.ports.clock,
      scheduler,
      timers: session.ports.timers,
      rng,
      createId: node.ports.createId,
    },
    network: wrapRoomNetwork({
      kernel: session.network,
      scheduler,
      delivery,
      healthy: healthyNetwork,
      ...(mildFaults === true ? { faults: MILD_ROOM_FAULTS } : {}),
    }),
  };
}

function wireBoundaryCrash<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>): void {
  k.onBoundaryCrash = (clientKey) => {
    const slot = k.slots.get(clientKey);
    if (slot === undefined || slot.crashed) return;
    crashClientSync(k, slot);
  };
}

type KernelHolder<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
> = {
  k: RoomKernel<S, C, E> | null;
};

function createBootSchedule<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(args: {
  readonly deps: RoomHarnessRuntimeDeps;
  readonly topic: string;
  readonly serverQueue: SerialQueue;
  readonly holder: KernelHolder<S, C, E>;
}): BoundSchedule {
  return createTimerScheduleStack({
    clock: args.deps.clock,
    timers: args.deps.timers,
    createId: args.deps.createId,
    topic: args.topic,
    enqueueWake: (work) => {
      void args.serverQueue.enqueue(async () => {
        if (args.holder.k !== null) tripScheduleWakeCrashes(args.holder.k);
        await work();
      });
    },
  });
}

function routeClientMessagesToServer<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(args: {
  readonly network: HarnessRoomNetwork;
  readonly serverQueue: SerialQueue;
  readonly holder: KernelHolder<S, C, E>;
  readonly server: RoomServer<S, C, E, string>;
}): void {
  args.network.registerServer(async (msg) => {
    await args.serverQueue.enqueue(() =>
      (args.holder.k?.server ?? args.server)
        .peer(msg.connectionId, msg.identity)
        .receive(msg.payload)
    );
  });
}

async function createRoomKernel<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(args: KernelBootArgs<S, C, E>): Promise<RoomKernel<S, C, E>> {
  const delivery = args.delivery ?? 'datagram';
  const { deps, network } = resolveKitPorts({ ...args, delivery });
  const topic = args.topic ?? `harness:${deps.createId()}`;
  const storage = args.storage ?? new InMemoryRoomStorage();
  const serverQueue = new SerialQueue();
  const boundary = createRoomEdgeFaultController();
  const holder: KernelHolder<S, C, E> = { k: null };
  const schedule = createBootSchedule({ deps, topic, serverQueue, holder });
  const server = createKitServer({
    topic,
    module: args.serverModule ?? args.module,
    storage,
    clock: deps.clock,
    handler: schedule.handler,
    timers: deps.timers,
    authorize: args.authorize,
  });
  const bindScheduleInject = bindScheduleInjectFor<S, C, E>(schedule);
  bindScheduleInject(server);
  await server.ready;
  routeClientMessagesToServer({ network, serverQueue, holder, server });
  const k: RoomKernel<S, C, E> = {
    seed: deps.seed,
    topic,
    module: args.module,
    clock: deps.clock,
    scheduler: deps.scheduler,
    timers: deps.timers,
    createId: deps.createId,
    rng: deps.rng,
    storage,
    openClientStorage:
      args.openClientStorage ?? (() => new InMemoryClientStorage()),
    openClient: args.openClient,
    grantsFor: args.grantsFor ?? (() => NO_GRANTS),
    server,
    network,
    delivery,
    serverQueue,
    slots: new Map(),
    handles: new Map(),
    boundary,
    carryOnAfterMs: args.carryOnAfterMs,
    serverCrashed: false,
    scheduleDispose: schedule.dispose,
    bindScheduleInject,
  };
  wireBoundaryCrash(k);
  holder.k = k;
  return k;
}

function makeDrainCtx<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>) {
  return () => ({
    seed: k.seed,
    now: () => k.clock.now(),
    network: k.network,
    scheduler: k.scheduler,
    serverQueue: k.serverQueue,
    clients: k.slots,
    carryOnAfterMs: k.carryOnAfterMs,
  });
}

async function addKitClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  args: {
    readonly id: string;
    readonly identity?: string;
    readonly clientId?: string;
  }
): Promise<RoomHarnessClient<S, C, E>> {
  if (k.handles.has(args.id)) {
    throw new Error(`addClient: duplicate id ${args.id}`);
  }
  const identity = args.identity ?? args.id;
  const clientId = args.clientId ?? args.id;
  const slot: RoomHarnessClientSlot<S, C, E> = {
    key: args.id,
    room: null,
    transport: null,
    clientStorage: k.openClientStorage({ id: identity, clientId }),
    connectionId: '',
    identity,
    clientId,
    crashed: false,
  };
  k.slots.set(args.id, slot);
  await attachClient(k, slot);
  const handle = buildRoomHarnessClient(k, slot);
  k.handles.set(args.id, handle);
  return handle;
}

async function serverCrashImpl<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, warned: boolean): Promise<void> {
  if (k.serverCrashed) return;
  if (warned) await k.server.setAvailability(false);
  k.scheduleDispose();
  k.server.dispose();
  for (const slot of k.slots.values()) {
    if (slot.connectionId.length > 0) {
      if (k.server.hasConnection(slot.connectionId)) {
        k.server.detach(slot.connectionId);
      }
      slot.connectionId = '';
    }
    slot.stopWatching?.();
    slot.transport?.softDisconnect();
  }
  k.serverCrashed = true;
  await drainRoomHarness(makeDrainCtx(k)());
}

async function recreateKitServer<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, boot: KernelBootArgs<S, C, E>): Promise<void> {
  const schedule = createTimerScheduleStack({
    clock: k.clock,
    timers: k.timers,
    createId: k.createId,
    topic: k.topic,
    enqueueWake: (work) => {
      void k.serverQueue.enqueue(async () => {
        tripScheduleWakeCrashes(k);
        await work();
      });
    },
  });
  k.scheduleDispose();
  k.scheduleDispose = schedule.dispose;
  const server = createKitServer({
    topic: k.topic,
    module: boot.serverModule ?? boot.module,
    storage: k.storage,
    clock: k.clock,
    handler: schedule.handler,
    timers: k.timers,
    authorize: boot.authorize,
  });
  k.bindScheduleInject = bindScheduleInjectFor(schedule);
  k.bindScheduleInject(server);
  await server.ready;
  k.server = server;
  k.serverCrashed = false;
  for (const slot of k.slots.values()) {
    if (slot.crashed || slot.room === null || slot.transport === null) continue;
    if (slot.connectionId.length === 0) {
      await softReconnectClient(k, slot);
      continue;
    }
    const transport = slot.transport;
    k.server.attach({
      id: slot.connectionId,
      send: (msg) => {
        transport.enqueueFromServer(msg);
      },
      actor: actorOf(slot),
      grants: k.grantsFor(actorOf(slot)),
      ...{ silent: true },
    });
  }
}

async function prepareKitForSettle<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, recreateServer: () => Promise<void>): Promise<void> {
  k.boundary.clearCrashArms();
  if (k.serverCrashed) {
    await recreateServer();
  }
  for (const slot of k.slots.values()) {
    if (slot.crashed || slot.room === null) {
      await restartClient(k, slot);
    }
  }
}

function makeKitDispose<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>): () => Promise<void> {
  let disposed = false;
  return async () => {
    if (disposed) return;
    disposed = true;
    for (const slot of [...k.slots.values()]) {
      await destroyClient(k, slot);
    }
    k.slots.clear();
    k.handles.clear();
    k.scheduleDispose();
    k.server.dispose();
  };
}

function roomConverged<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(
  k: RoomKernel<S, C, E>,
  clients: RoomKernel<S, C, E>['slots']
): Promise<boolean> {
  return checkRoomConverged({
    module: k.module,
    storage: k.storage,
    topic: k.topic,
    getServer: () => k.server,
    clients,
  });
}

function domainQueriesOf<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>) {
  return {
    serverSnapshot: () =>
      foldServerDomainState({
        module: k.module,
        storage: k.storage,
        topic: k.topic,
      }),
    serverHash: () =>
      serverDomainHash({
        module: k.module,
        storage: k.storage,
        topic: k.topic,
      }),
    converged: () => roomConverged(k, k.slots),
    undisturbedClientsConverged: () =>
      roomConverged(
        k,
        new Map(
          [...k.slots].filter(
            ([id, slot]) => !slot.crashed && !k.network.lostMessages(id)
          )
        )
      ),
    checkInvariants: async () => {
      for (const slot of k.slots.values()) {
        if (slot.room !== null) await slot.room.persistence.flush();
      }
      return checkRoomInvariants({
        module: k.module,
        storage: k.storage,
        topic: k.topic,
        server: k.server,
        seed: k.seed,
        clients: [...k.slots.values()].map((s) => ({
          key: s.key,
          room: s.room,
          clientStorage: s.clientStorage,
          crashed: s.crashed,
        })),
      });
    },
  };
}

async function ensureKitClientConnected<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, key: string): Promise<void> {
  const slot = k.slots.get(key);
  if (slot === undefined) return;
  if (slot.crashed || slot.room === null) {
    await restartClient(k, slot);
    return;
  }
  await softDisconnectClient(k, slot);
  await softReconnectClient(k, slot);
}

async function reviveKit<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(k: RoomKernel<S, C, E>, prepareForIdle: () => Promise<void>): Promise<void> {
  await recoverAllRoom({
    ...makeDrainCtx(k)(),
    module: k.module,
    storage: k.storage,
    topic: k.topic,
    getServer: () => k.server,
    prepareForIdle,
    ensureConnected: (key) => ensureKitClientConnected(k, key),
  });
}

export async function createRoomHarnessRuntime<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
>(args: OpenRoomHarnessArgs<S, C, E>): Promise<RoomHarnessRuntime<S, C, E>> {
  const k = await createRoomKernel(args);
  const recreateServer = (): Promise<void> => recreateKitServer(k, args);
  const prepareForIdle = (): Promise<void> =>
    prepareKitForSettle(k, recreateServer);
  const kit = assembleRoomHarnessRuntime(k, {
    addClient: (a) => addKitClient(k, a),
    recreateServer,
    prepareForIdle,
    recoverAll: () => reviveKit(k, prepareForIdle),
    serverCrash: () => serverCrashImpl(k, true),
    serverKill: () => serverCrashImpl(k, false),
    dispose: makeKitDispose(k),
    domainQueries: domainQueriesOf(k),
    drainCtx: makeDrainCtx(k),
  });
  args.session.onDispose(kit.dispose);
  return kit;
}
