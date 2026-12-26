import { simulationDeviceRoom } from '@libs/game-session-harness-ts/simulation-device-room';
import {
  type SimulationRoomOperation,
  simulationRoomChoice,
  simulationRoomFixture,
  simulationRoomGame,
} from '@libs/game-session-harness-ts/simulation-room-fixture';
import { connectSimulationRoomFixture } from '@libs/game-session-harness-ts/simulation-room-presentation';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
} from '@libs/light-cycles-shared-ts/light-cycles-game';
import {
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@libs/light-cycles-shared-ts/light-cycles-position';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { RoomHarnessRuntime } from '@pkgs/room-root-harness-ts/api';
import { ROOM_VIRTUAL_RUNTIME } from '@pkgs/room-root-harness-ts/boot';
import { createRoomHarnessRuntime } from '@pkgs/room-root-harness-ts/create-room-harness';
import type { RoomHarnessClient } from '@pkgs/room-root-harness-ts/handles';
import { ROOM_RESOURCES } from './light-cycles-lifecycle-invariant';
import { orderedNetwork } from './light-cycles-ordered-network';
import {
  countingRoom,
  type SubscriptionLedger,
  withTickSubscriptionLedger,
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

type LifecycleRecord = {
  readonly requested: number;
  readonly mode: LifecycleMode;
  readonly games: string[];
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
  readonly records: LifecycleRecord[];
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

function mountScreens(world: LifecycleWorld, room: Room) {
  return room.people.map((person) =>
    connectSimulationRoomFixture(MODES[room.record.mode].game, {
      owner: person.id,
      room: countingRoom(
        present(person.room(), 'person.room()'),
        room.subscriptions
      ),
      clock: world.session.ports.clock,
      timers: room.device.timers,
      createId: world.session.ports.createId,
      changed: () => {},
      failed: (error) => room.record.errors.push(String(error)),
    })
  );
}

async function playToCompletion(room: Room): Promise<void> {
  const host = present(room.people[0], 'room.people[0]');
  for (let elapsed = 0; elapsed <= 300_000; elapsed += 1000) {
    if (current(host)?.status === 'completed') return;
    await room.kit.runFor(1000);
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

async function runRoomLifecycle(
  world: LifecycleWorld,
  mode: LifecycleMode,
  games: number,
  ticks: SubscriptionLedger
): Promise<void> {
  const room = await openRoom(world, mode, games, ticks);
  for (let game = 0; game < games; game++) {
    if (game > 0) await rematch(room);
    room.record.games.push(
      present(
        current(present(room.people[0], 'room.people[0]')),
        'current(room.people[0]!)'
      ).id
    );
    const screens = mountScreens(world, room);
    try {
      await room.kit.runFor(100);
      await playToCompletion(room);
    } finally {
      for (const screen of screens) screen.dispose();
    }
    await room.kit.runFor(100);
    room.record.between.push(sample(room));
  }
  await room.kit.dispose();
  const scheduler = world.session.scheduler.underlying;
  Object.assign(world.session, { waitForIdle: () => scheduler.runFor(0) });
  await scheduler.runFor(1000);
  room.record.after = sample(room);
}

export const playRoomLifecycle = defineAction({
  name: 'playRoomLifecycle',
  sample: () => (rng) => [
    rng.next() < 0.5 ? 'duel-practice' : 'quad-shared',
    1 + Math.floor(rng.next() * 3),
  ],
  act: async (world: LifecycleWorld, mode: LifecycleMode, games: number) => {
    const ticks: SubscriptionLedger = { active: 0 };
    await withTickSubscriptionLedger(ticks, () =>
      runRoomLifecycle(world, mode, games, ticks)
    );
  },
});

const lightCyclesLifecycleSystem = defineSystem({
  name: 'light-cycles-room-lifecycle',
  runtimes: [ROOM_VIRTUAL_RUNTIME],
  create: (session: Session): LifecycleWorld => ({ session, records: [] }),
  actions: [playRoomLifecycle],
});

export const LIGHT_CYCLES_LIFECYCLE_TARGET = systemTarget<LifecycleWorld>({
  id: 'games/light-cycles/room-lifecycle',
  title: 'Light Cycles room resources across rematches and disposal',
  domain: 'resources',
  sources: [
    'libs/game-session-client-ts',
    'libs/game-simulation-shared-ts',
    'libs/light-cycles-shared-ts',
  ],
  mechanisms: ['invariant', 'property-based'],
  simulation:
    'Production rooms and device replicas play out duels and four-seat games with virtual time and ordered links. Timer and subscription probes track the resources they hold.',
  system: lightCyclesLifecycleSystem,
  invariants: [ROOM_RESOURCES],
  observe: ({ records }) => ({
    rooms: records.length,
    mode: records.at(-1)?.mode ?? null,
    games: records.at(-1)?.games.length ?? 0,
  }),
  maxSteps: 2,
});
