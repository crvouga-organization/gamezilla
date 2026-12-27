import { present } from '@platform/assert-shared/present';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { RoomHarnessRuntime } from '@platform/room-harness/api';
import { ROOM_VIRTUAL_RUNTIME } from '@platform/room-harness/boot';
import { createRoomHarnessRuntime } from '@platform/room-harness/create-room-harness';
import type { RoomHarnessClient } from '@platform/room-harness/handles';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { simulationDeviceRoom } from '@product/game-session-harness/simulation-device-room';
import {
  type SimulationRoomOperation,
  simulationRoomChoice,
  simulationRoomFixture,
  simulationRoomGame,
} from '@product/game-session-harness/simulation-room-fixture';
import { connectSimulationRoomFixture } from '@product/game-session-harness/simulation-room-presentation';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
} from '@product/light-cycles-shared/light-cycles-game';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import {
  ROOM_RESOURCES,
  SCREENS_RESUME,
} from './light-cycles-lifecycle-invariant';
import { orderedNetwork } from './light-cycles-ordered-network';
import {
  countingRoom,
  type SubscriptionLedger,
  withTickSubscriptionScope,
} from './light-cycles-resource-probes';
import { type TimerProbe, timerProbe } from './light-cycles-timer-probe';

export type LifecycleMode = 'duel-practice' | 'quad-shared';

const MODES = {
  'duel-practice': { game: lightCyclesDuelShared, players: ['alice', null] },
  'quad-shared': {
    game: lightCyclesQuadShared,
    players: ['alice', 'bob', null, null],
  },
} as const;

export type ResourceSample = {
  readonly roomTimers: number;
  readonly deviceTimers: number;
  readonly tickSubscriptions: number;
  readonly roomSubscriptions: number;
  readonly queuedFrames: number;
  readonly pendingCommands: number;
};

type ScreenSample = {
  readonly owner: string;
  readonly game: string | null;
  readonly live: boolean;
  readonly positions: number;
};

type LifecycleRecord = {
  readonly requested: number;
  readonly mode: LifecycleMode;
  readonly games: string[];
  readonly screens: ScreenSample[][];
  readonly running: ResourceSample[];
  readonly between: ResourceSample[];
  after: ResourceSample | null;
  readonly errors: string[];
};

type Room = {
  readonly kit: RoomHarnessRuntime;
  readonly people: readonly RoomHarnessClient[];
  readonly room: TimerProbe;
  readonly device: TimerProbe;
  readonly ticks: SubscriptionLedger;
  readonly subscriptions: SubscriptionLedger;
  readonly queued: () => number;
  readonly record: LifecycleRecord;
};

export type LifecycleWorld = {
  readonly session: Session;
  readonly reconnect: typeof connectSimulationRoomFixture;
  readonly records: LifecycleRecord[];
  readonly faults: FaultRecorder;
  remountAfterMs: number | null;
};

function seatCountOf(players: readonly unknown[]): 2 | 4 {
  return players.length === 4 ? 4 : 2;
}

function current(client: RoomHarnessClient) {
  const room = client.room();
  return room === null ? null : simulationRoomGame(room.state.read());
}

function sample(room: Room): ResourceSample {
  return {
    roomTimers: room.room.outstanding(),
    deviceTimers: room.device.outstanding(),
    tickSubscriptions: room.ticks.active,
    roomSubscriptions: room.subscriptions.active,
    queuedFrames: room.queued(),
    pendingCommands: room.people.reduce(
      (total, person) =>
        total + (person.room()?.diagnostics.pendingIds().length ?? 0),
      0
    ),
  };
}

async function openRoom(
  world: LifecycleWorld,
  mode: LifecycleMode,
  requested: number,
  ticks: SubscriptionLedger
): Promise<Room> {
  const { session } = world;
  const network = orderedNetwork(session);
  const roomTimers = timerProbe(session.ports.clock, session.ports.timers);
  const { game, players } = MODES[mode];
  const kit = await createRoomHarnessRuntime({
    session: {
      ...session,
      network,
      ports: { ...session.ports, timers: roomTimers.timers },
    },
    module: simulationRoomFixture(
      {
        game,
        id: session.ports.createId(),
        players,
        viewers: [],
        position: lightCyclesPositionCodec(seatCountOf(players)).encode(
          lightCyclesStart(seatCountOf(players), 1)
        ),
      },
      session.ports.clock,
      session.ports.random
    ),
    topic: `space:light-cycles-lifecycle-${world.records.length}`,
  });
  session.onDispose(kit.dispose);
  Object.assign(session, { waitForIdle: kit.drain });
  const people: RoomHarnessClient[] = [];
  for (const person of players)
    if (person !== null) people.push(await kit.addClient({ id: person }));
  await kit.drain();
  const record: LifecycleRecord = {
    mode,
    requested,
    games: [],
    screens: [],
    running: [],
    between: [],
    after: null,
    errors: [],
  };
  world.records.push(record);
  return {
    kit,
    people,
    room: roomTimers,
    device: timerProbe(session.ports.clock, session.ports.timers),
    ticks,
    subscriptions: { active: 0 },
    queued: network.queued,
    record,
  };
}

function mountScreens(
  world: LifecycleWorld,
  room: Room,
  connect = connectSimulationRoomFixture
) {
  return room.people.map((person) => {
    let live = false;
    let positions = 0;
    let last: string | null = null;
    const screen = connect(MODES[room.record.mode].game, {
      owner: person.id,
      room: countingRoom(
        present(person.room(), 'person.room()'),
        room.subscriptions
      ),
      clock: world.session.ports.clock,
      timers: room.device.timers,
      createId: world.session.ports.createId,
      changed: ({ stale, paused, position }) => {
        live = !stale && !paused && position !== null;
        if (live && position !== last) {
          positions++;
          last = position;
        }
      },
      failed: (error) => room.record.errors.push(String(error)),
    });
    return {
      dispose: screen.dispose,
      read: (): ScreenSample => ({
        owner: person.id,
        game: current(person)?.id ?? null,
        live,
        positions,
      }),
    };
  });
}

async function playToCompletion(
  room: Room,
  screens: ReturnType<typeof mountScreens>
): Promise<void> {
  const host = present(room.people[0], 'room.people[0]');
  for (let elapsed = 0; elapsed <= 300_000; elapsed += 1000) {
    if (current(host)?.status === 'completed') return;
    await room.kit.runFor(1000);
    if (elapsed === 0)
      room.record.screens.push(screens.map((screen) => screen.read()));
    if (current(host)?.status === 'active')
      room.record.running.push(sample(room));
  }
  throw new Error(`the ${room.record.mode} game never finished`);
}

async function choose(
  room: Room,
  person: RoomHarnessClient,
  operation: SimulationRoomOperation
): Promise<void> {
  const device = present(person.room(), 'person.room()');
  simulationDeviceRoom(device, person.id).command(
    simulationRoomChoice(
      MODES[room.record.mode].game,
      device.state.read(),
      operation,
      Math.floor(room.kit.clock.now())
    )
  );
  await room.kit.runFor(50);
}

async function rematch(room: Room): Promise<void> {
  const [host] = room.people;
  for (const person of room.people) await choose(room, person, 'rematch');
  if (current(present(host, 'host'))?.status !== 'active')
    throw new Error(`the ${room.record.mode} rematch did not start`);
}

export const interruptScreens = defineAction<LifecycleWorld, [number]>({
  name: 'interruptScreens',
  enabled: (world) => world.remountAfterMs === null,
  sample: () => (rng) => [Math.floor(rng.next() * 500)],
  act: (world, ms) => {
    world.remountAfterMs = ms;
  },
});

async function playWithScreens(
  world: LifecycleWorld,
  room: Room
): Promise<void> {
  let screens = mountScreens(world, room);
  try {
    const ms = world.remountAfterMs;
    if (ms !== null) {
      await room.kit.runFor(ms);
      for (const screen of screens) screen.dispose();
      screens = mountScreens(world, room, world.reconnect);
      world.remountAfterMs = null;
      world.faults.visit(interruptScreens.name, [ms], true);
    } else if (room.record.games.length === 1) {
      for (const delay of [0, 1, 100, 499])
        world.faults.visit(interruptScreens.name, [delay], false);
    }
    await room.kit.runFor(100);
    await playToCompletion(room, screens);
  } finally {
    for (const screen of screens) screen.dispose();
  }
}

export const playRoomLifecycle = defineAction({
  name: 'playRoomLifecycle',
  sample: () => (rng) => [
    rng.next() < 0.5 ? 'duel-practice' : 'quad-shared',
    1 + Math.floor(rng.next() * 3),
  ],
  act: (world: LifecycleWorld, mode: LifecycleMode, games: number) => {
    const ticks: SubscriptionLedger = { active: 0 };
    return withTickSubscriptionScope(ticks, async () => {
      const room = await openRoom(world, mode, games, ticks);
      for (let game = 0; game < games; game++) {
        if (game > 0) await rematch(room);
        room.record.games.push(
          present(
            current(present(room.people[0], 'room.people[0]')),
            'current(room.people[0]!)'
          ).id
        );
        await playWithScreens(world, room);
        await room.kit.runFor(100);
        room.record.between.push(sample(room));
      }
      await room.kit.dispose();
      const scheduler = world.session.scheduler.underlying;
      Object.assign(world.session, { waitForIdle: () => scheduler.runFor(0) });
      await scheduler.runFor(1000);
      room.record.after = sample(room);
    });
  },
});

export function lightCyclesLifecycleTarget(
  reconnect = connectSimulationRoomFixture
) {
  const lightCyclesLifecycleSystem = defineSystem({
    name: 'light-cycles-room-lifecycle',
    runtimes: [ROOM_VIRTUAL_RUNTIME],
    create: (session: Session): LifecycleWorld => ({
      session,
      reconnect,
      records: [],
      faults: createFaultRecorder(),
      remountAfterMs: null,
    }),
    actions: [playRoomLifecycle, interruptScreens],
  });

  return systemTarget<LifecycleWorld>({
    id: 'games/light-cycles/room-lifecycle',
    title: 'Light Cycles room resources across rematches and disposal',
    domain: 'resources',
    sources: [
      'product/play/game-session-client',
      'product/play/game-simulation-shared',
      'product/games/light-cycles/light-cycles-shared',
    ],
    mechanisms: ['invariant', 'property-based', 'fault-injection'],
    watchFaults: ({ faults }) => faults.watch(interruptScreens.name),
    faults: {
      interruptScreens: {
        fault: 'lifecycle-race',
        level: 'ordinary',
        boundary: 'device screens to game replicas',
        contract:
          'All screens can unmount and reconnect to a running game while its timers and subscriptions are active.',
      },
    },
    simulation:
      'Production rooms and device replicas play out duels and four-seat games with virtual time and ordered links. Timer and subscription probes track the resources they hold.',
    system: lightCyclesLifecycleSystem,
    invariants: [ROOM_RESOURCES, SCREENS_RESUME],
    observe: ({ records, remountAfterMs }) => ({
      remountPending: remountAfterMs !== null,
      rooms: records.length,
      mode: records.at(-1)?.mode ?? null,
      games: records.at(-1)?.games.length ?? 0,
    }),
    maxSteps: 3,
  });
}

export const LIGHT_CYCLES_LIFECYCLE_TARGET = lightCyclesLifecycleTarget();
