import { present } from '@platform/assert-shared/present';
import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { ROOM_VIRTUAL_RUNTIME } from '@platform/room-harness/boot';
import { watchRoomInjections } from '@platform/room-harness/connection-faults';
import { createRoomHarnessRuntime } from '@platform/room-harness/create-room-harness';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import {
  DELIVERY_WINDOW,
  IMPAIRMENTS,
  type NetworkWindow,
  roomFallsQuiet,
  SLOWEST_DELIVERY_MS,
  watchDelivery,
} from '@product/game-session-harness/delivery-window';
import type { SimulationRoomParts } from '@product/game-session-harness/room-module-changes';
import { simulationDeviceRoom } from '@product/game-session-harness/simulation-device-room';
import {
  simulationRoomCourt,
  simulationRoomFixture,
} from '@product/game-session-harness/simulation-room-fixture';
import { connectSimulationRoomFixture } from '@product/game-session-harness/simulation-room-presentation';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import {
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import {
  pongGameShared,
  pongPositionCodec,
} from '@product/pong-shared/pong-game';
import type { PongState } from '@product/pong-shared/pong-state';
import { PONG_NETWORK_INVARIANTS } from './pong-network-invariants';

function rallyPosition(seed: string): string {
  const game = present(
    pongGameShared.registration.simulation,
    'pongGameShared.registration.simulation'
  );
  const engine = new FixedStepSimulation(game.initialize(seed), game.step, {
    ...game.timing,
    seed,
  });
  for (let tick = 0; tick < game.timing.tickRate * 3.75; tick++)
    engine.advanceTicks(1);
  return game.codec.encode(engine.snapshot().state);
}

const PEERS = ['alice', 'bob', 'carol'] as const;

type Peer = (typeof PEERS)[number];

type PongView = {
  readonly position: string | null;
  readonly paused: boolean;
  readonly stale: boolean;
};

type PongInterruption = {
  readonly id: Peer;
  readonly before: string | null;
  readonly offline: string | null;
  readonly paused: boolean[];
};

type NetworkRoom = Parameters<typeof connectSimulationRoomFixture>[1]['room'];

type NetworkRecord = {
  readonly views: Map<string, PongView>;
  readonly ticks: Map<string, number>;
  readonly history: Map<string, PongState[]>;
  readonly errors: unknown[];
  readonly connections: Map<
    string,
    ReturnType<typeof connectSimulationRoomFixture>
  >;
};

function noInterruption(): PongInterruption | null {
  return null;
}

function appendHistory(
  history: Map<string, PongState[]>,
  owner: string,
  state: PongState
): void {
  const states = history.get(owner) ?? [];
  states.push(state);
  history.set(owner, states);
}

function recordView(record: NetworkRecord, owner: string, view: PongView) {
  const previous = record.views.get(owner);
  record.views.set(owner, view);
  if (previous?.position === view.position) return;
  const state =
    view.position === null ? null : pongPositionCodec.decode(view.position);
  if (view.position !== null && state === null)
    record.errors.push(
      new Error('The Pong presentation produced an invalid court')
    );
  if (state !== null) appendHistory(record.history, owner, state);
}

type NetworkOwner = {
  readonly owner: string;
  readonly room: NetworkRoom;
  readonly connect?: SimulationRoomParts['connect'];
};

function connectNetworkOwner(
  session: Session,
  record: NetworkRecord,
  { owner, room, connect = connectSimulationRoomFixture }: NetworkOwner
) {
  const connection = connect(pongGameShared, {
    owner,
    room,
    clock: session.ports.clock,
    timers: session.ports.timers,
    createId: session.ports.createId,
    accepted: (message) => {
      if (SimulationStateChanged.is(message))
        record.ticks.set(owner, message.payload.tick);
    },
    changed: (view) => recordView(record, owner, view),
    failed: (error) => record.errors.push(error),
  });
  session.onDispose(connection.dispose);
  return connection;
}

function openNetworkRoom(
  session: Session,
  { module = (production) => production }: SimulationRoomParts
) {
  const id = session.ports.createId();
  return createRoomHarnessRuntime({
    session,
    module: module(
      simulationRoomFixture(
        {
          game: pongGameShared,
          id,
          viewers: ['carol'],
          position: rallyPosition(id),
        },
        session.ports.clock,
        session.ports.random
      )
    ),
    topic: 'space:pong-network',
    delivery: 'socket',
    carryOnAfterMs: SLOWEST_DELIVERY_MS,
  });
}

async function createNetworkPong(session: Session, parts: SimulationRoomParts) {
  const kit = await openNetworkRoom(session, parts);
  Object.assign(session, { waitForIdle: kit.drain });
  const record: NetworkRecord = {
    views: new Map(),
    ticks: new Map(),
    history: new Map(),
    errors: [],
    connections: new Map(),
  };
  for (const owner of PEERS) {
    const client = await kit.addClient({ id: owner });
    await kit.drain();
    const room = present(client.room(), 'client.room()');
    record.connections.set(
      owner,
      connectNetworkOwner(session, record, {
        owner,
        room,
        connect: parts.connect,
      })
    );
  }
  await kit.runFor(20);
  return {
    session,
    kit,
    ...record,
    interruption: noInterruption(),
  };
}
export type PongNetwork = Awaited<ReturnType<typeof createNetworkPong>>;

function guidePlayers(s: PongNetwork): void {
  present(
    s.connections.get('alice'),
    "s.connections .get('alice')"
  ).replica.control('white', { kind: 'target', target: 0.3 });
  present(
    s.connections.get('bob'),
    "s.connections .get('bob')"
  ).replica.control('black', { kind: 'target', target: 0.7 });
}

export const impairPongDelivery = defineAction({
  name: 'impairPongDelivery',
  sample: () => gen(DELIVERY_WINDOW),
  act: async (s: PongNetwork, window: NetworkWindow) => {
    const { faults, hold } = window;
    const affected = watchDelivery(s, window);
    const effects = PEERS.map((id) => s.kit.net(id).set(faults));
    const held = hold ? s.kit.net('carol').set({ toClient: 'hold' }) : null;
    try {
      guidePlayers(s);
      for (let frame = 0; frame < 12; frame++) await s.kit.scheduler.runFor(25);
      if (affected()) s.kit.faultFired('impairPongDelivery', [window]);
    } finally {
      held?.restore();
      for (const effect of effects) effect.restore();
    }
    await s.kit.recoverAll();
  },
});

export const interruptPongConnection = defineAction({
  name: 'interruptPongConnection',
  sample: () => (rng) => [
    present(
      PEERS[Math.floor(rng.next() * PEERS.length)],
      'a player or spectator'
    ),
  ],
  act: async (s: PongNetwork, id: Peer) => {
    await s.kit.recoverAll();
    const before = present(s.views.get(id), 's.views.get(id)').position;
    const client = present(s.kit.clients.get(id), 'a Pong device');
    const connected = client.isConnected();
    await s.kit.node(id).disconnect();
    if (connected && !client.isConnected())
      s.kit.faultFired('interruptPongConnection', [id]);
    await s.kit.runFor(80);
    s.interruption = {
      id,
      before,
      offline: present(s.views.get(id), 's.views.get(id)').position,
      paused: ['alice', 'bob'].map(
        (who) => present(s.views.get(who), 's.views.get(who)').paused
      ),
    };
    await s.kit.node(id).reconnect();
    await s.kit.runFor(20);
  },
});

function pongDeviceRoom(s: PongNetwork, id: string) {
  const client = present(s.kit.clients.get(id), 'Pong client');
  return simulationDeviceRoom(present(client.room(), 'Pong room'), id);
}

const FIRST_EXPIRED_CONTROL_TICK = 16;

export const challengePongInput = defineAction({
  name: 'challengePongInput',
  act: async (s: PongNetwork) => {
    for (
      let frame = 0;
      frame < 20 && (s.ticks.get('alice') ?? 0) < FIRST_EXPIRED_CONTROL_TICK;
      frame++
    )
      await s.kit.runFor(20);
    const committed = await s.kit.server.readCommittedState();
    const court = present(
      simulationRoomCourt(committed),
      'the live Pong authority'
    );
    const epoch = `${court.execution.epoch}:${court.execution.inputGeneration}`;
    pongDeviceRoom(s, 'carol').live.send(
      SubmitSimulationInput({
        version: 1,
        epoch,
        playerId: 'white',
        sequence: 9000,
        tick: court.execution.tick + 3,
        value: { kind: 'target', target: 1 },
      })
    );
    pongDeviceRoom(s, 'alice').live.send(
      SubmitSimulationInput({
        version: 1,
        epoch,
        playerId: 'white',
        sequence: 9000,
        tick: 1,
        value: { kind: 'target', target: 1 },
      })
    );
    await s.kit.drain();
  },
});

async function settlePongDelivery(s: PongNetwork) {
  await s.kit.recoverAll();
  for (let frame = 0; frame < 20; frame++) {
    guidePlayers(s);
    await s.kit.runFor(20);
  }
  for (const connection of s.connections.values()) connection.replica.release();
  await s.kit.drain();
  await s.kit.server.setAvailability(false);
  await s.kit.runFor(20);
}

export function pongNetworkSystem(parts: SimulationRoomParts = {}) {
  return defineSystem({
    name: 'pong-adverse-delivery',
    runtimes: [ROOM_VIRTUAL_RUNTIME],
    create: (session) => createNetworkPong(session, parts),
    actions: [impairPongDelivery, interruptPongConnection, challengePongInput],
  });
}

export const PONG_NETWORK: SystemDefinition<PongNetwork> = {
  id: 'games/pong/room',
  title: 'Pong delivery, disconnects and recovery in a shared room',
  domain: 'multiplayer',
  sources: [
    'product/play/game-simulation-shared',
    'product/play/game-session-client',
    'product/games/pong/pong-shared',
    'platform/room/room-server',
  ],
  mechanisms: ['invariant', 'fault-injection'],
  simulation:
    'Two players and a spectator start during a rally in the production room with virtual time and in-memory datagrams.',
  system: pongNetworkSystem(),
  watchFaults: watchRoomInjections<PongNetwork>(
    {
      interruptPongConnection: ({ kit }) =>
        PEERS.filter((id) => kit.clients.get(id)?.isConnected()).map((id) => [
          id,
        ]),
      impairPongDelivery: () => IMPAIRMENTS.map((window) => [window]),
    },
    { seededNetwork: ['impairPongDelivery'] }
  ),
  faults: {
    interruptPongConnection: {
      fault: 'disconnect',
      level: 'ordinary',
      boundary: 'room connection',
      contract:
        'A player or a watcher can lose their connection during a rally.',
    },
    impairPongDelivery: {
      fault: 'message-loss',
      level: 'harsh',
      boundary: 'room datagrams',
      contract: 'Snapshots can be lost, delayed, duplicated or reordered.',
    },
  },
  observe: (s) => ({
    views: [...s.views.values()].map(({ position }) => position),
    interrupted: s.interruption?.id ?? null,
    stale: [...s.views.values()].filter((view) => view.stale).length,
  }),
  settle: async ({ surface, run }) => {
    await settlePongDelivery(surface);
    await roomFallsQuiet(surface);
    await run.until(({ views }) => [...views.values()], {
      pred: (views) =>
        views.length === PEERS.length &&
        views.every((peer) => peer.paused && !peer.stale),
      maxMs: 250,
    });
  },
  invariants: PONG_NETWORK_INVARIANTS,
  maxSteps: 4,
};

export const PONG_NETWORK_TARGET = systemTarget(PONG_NETWORK);
