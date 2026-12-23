import { connectRoomSimulation } from '@libs/game-session-client-ts/room-simulation-session';
import type { GameRegistration } from '@libs/game-session-shared-ts/game-definition';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  RequestSimulationSnapshot,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { OpenRoomHarnessArgs } from '@pkgs/room-root-harness-ts/api';
import { ROOM_VIRTUAL_RUNTIME } from '@pkgs/room-root-harness-ts/boot';
import { createRoomHarnessRuntime } from '@pkgs/room-root-harness-ts/create-room-harness';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  type Delivery,
  playThroughPartition,
  raceControls,
  restartRace,
  retrySnapshots,
} from './delivery-actions';
import { DELIVERY_WINDOW, type NetworkWindow } from './delivery-window';
import { checkDelivery } from './network-observations';
import { decode, networkRace } from './network-race';
import { simulationDeviceRoom } from './simulation-device-room';
import { simulationRoomFixture } from './simulation-room-fixture';
import { virtualFrames } from './simulation-room-presentation';

export { type RaceInput, submitRaceInput } from './delivery-actions';

export const RACE_VIEWERS = ['alice', 'bob', 'eve'] as const;

export type RaceView = Parameters<
  Parameters<typeof connectRoomSimulation>[0]['changed']
>[0];
export type RaceRoomModule = ReturnType<typeof simulationRoomFixture>;
export type LiveNetworkOptions = {
  readonly room?: Pick<
    OpenRoomHarnessArgs,
    'delivery' | 'healthyNetwork' | 'carryOnAfterMs' | 'alarmTimers'
  >;
  readonly game?: GameRegistration;
  readonly module?: (production: RaceRoomModule) => RaceRoomModule;
  readonly accepted?: (
    identity: string,
    snapshot: SimulationSnapshotPayload
  ) => void;
  readonly shown?: (identity: string, view: RaceView) => void;
  readonly sent?: (identity: string, message: Message) => void;
  readonly timersOf?: (identity: string) => Session['ports']['timers'];
  readonly framesOf?: (
    identity: string,
    screen: DisplayFrames
  ) => DisplayFrames;
};

export type DisplayFrames = ReturnType<typeof virtualFrames>;
type DeviceRoom = ReturnType<typeof simulationDeviceRoom>;

function overheard(
  room: DeviceRoom,
  heard: (message: Message) => void
): DeviceRoom {
  return {
    ...room,
    live: {
      ...room.live,
      send: (message) => {
        const id = room.live.send(message);
        if (id !== null) heard(message);
        return id;
      },
    },
  };
}

function networkObservations() {
  return {
    positions: new Map<string, string | null>(),
    distances: new Map<string, number[]>(),
    stale: new Map<string, boolean>(),
    snapshots: new Map<string, SimulationSnapshotPayload>(),
    errors: new Array<unknown>(),
  };
}

function openRaceRoom(
  session: Session,
  id: string,
  {
    room = {},
    game = networkRace,
    module = (production) => production,
  }: LiveNetworkOptions
) {
  return createRoomHarnessRuntime({
    ...room,
    session,
    module: module(
      simulationRoomFixture(
        { game, id, viewers: ['eve'] },
        session.ports.clock,
        session.ports.random
      )
    ),
    topic: 'space:' + id,
  });
}

function recordView(
  observed: ReturnType<typeof networkObservations>,
  identity: string,
  next: RaceView
): void {
  observed.positions.set(identity, next.position);
  observed.stale.set(identity, next.stale);
  const state = next.position === null ? null : decode(next.position);
  if (state === null || next.paused) return;
  const history = observed.distances.get(identity) ?? [];
  history.push(state.distance);
  observed.distances.set(identity, history);
}

export async function createNetworkSurface(
  session: Session,
  id: string,
  options: LiveNetworkOptions = {}
) {
  const kit = await openRaceRoom(session, id, options);
  Object.assign(session, { waitForIdle: kit.drain });
  const observed = networkObservations();
  const connections = new Map<
    string,
    ReturnType<typeof connectRoomSimulation>
  >();
  const { registration } = options.game ?? networkRace;
  const rules = createTurnGames([registration]);
  const watchRace = (identity: string): void => {
    connections.get(identity)?.dispose();
    const room = present(
      kit.clients.get(identity)?.room(),
      'the room of a viewer'
    );
    const screen = virtualFrames(session.ports);
    const connection = connectRoomSimulation({
      room: overheard(simulationDeviceRoom(room, identity), (message) =>
        options.sent?.(identity, message)
      ),
      game: present(
        GameSessionsAttr.from(room.state.read()).current,
        'GameSessionsAttr.from(room.state.read()).current'
      ),
      owner: identity,
      clientId: identity,
      rules,
      clock: session.ports.clock,
      timers: options.timersOf?.(identity) ?? session.ports.timers,
      frames: options.framesOf?.(identity, screen) ?? screen,
      createId: session.ports.createId,
      accepted: (message) => {
        if (!SimulationStateChanged.is(message)) return;
        observed.snapshots.set(identity, message.payload);
        options.accepted?.(identity, message.payload);
      },
      changed: (next) => {
        recordView(observed, identity, next);
        options.shown?.(identity, next);
      },
      failed: (error) => observed.errors.push(error),
    });
    connections.set(identity, connection);
    session.onDispose(connection.dispose);
  };
  for (const identity of RACE_VIEWERS) {
    await kit.addClient({ id: identity });
    await kit.drain();
    watchRace(identity);
  }
  await kit.drain();
  return { session, kit, connections, watchRace, ...observed };
}
export type NetworkSurface = Awaited<ReturnType<typeof createNetworkSurface>>;

async function playRace(s: NetworkSurface) {
  raceControls(s, 4);
  await s.kit.scheduler.runFor(480);
}

const raceTogether = defineAction({ name: 'raceTogether', act: playRace });

export const impairNetwork = defineAction({
  name: 'impairNetwork',
  sample: () => gen(DELIVERY_WINDOW),
  act: async (s: NetworkSurface, window: NetworkWindow) => {
    const effects = RACE_VIEWERS.map((id) => s.kit.net(id).set(window.faults));
    const hold = window.hold
      ? s.kit.net('eve').set({ toClient: 'hold' })
      : null;
    try {
      await playRace(s);
    } finally {
      hold?.restore();
      for (const effect of effects) effect.restore();
    }
    await s.kit.drain();
  },
});

export async function pauseRaceForEverybody({
  kit,
}: Pick<NetworkSurface, 'kit'>): Promise<void> {
  await kit.runFor(200);
  await kit.server.setAvailability(false);
  await kit.drain();
  for (const client of kit.clients.values())
    present(client.room(), 'client.room()').live.send(
      RequestSimulationSnapshot({ version: 1 })
    );
  await kit.runFor(20);
}

export const LIVE_DELIVERY_TARGET = systemTarget<Delivery>({
  id: 'services/live-delivery',
  title: 'Live game delivery over lossy, unordered links',
  domain: 'multiplayer',
  sources: [
    'libs/game-session-client-ts',
    'libs/game-session-shared-ts',
    'libs/game-simulation-shared-ts',
    'pkgs/room-root-server-ts',
  ],
  mechanisms: ['invariant', 'fault-injection'],
  simulation:
    'Two players and a watcher use the production room and replica with virtual display frames. In-memory datagrams may be lost, held, duplicated or reordered.',
  system: defineSystem<Delivery, { id: string }>({
    name: 'live-counting-race-network',
    runtimes: [ROOM_VIRTUAL_RUNTIME],
    args: { id: 'race-1' },
    create: async (session, { id }) => ({
      ...(await createNetworkSurface(session, id)),
      samples: { replies: [] },
    }),
    actions: [
      raceTogether,
      impairNetwork,
      playThroughPartition,
      restartRace,
      retrySnapshots,
    ],
  }),
  faults: {
    impairNetwork: {
      fault: 'message-reordering',
      boundary: 'room datagrams',
      level: 'harsh',
      contract:
        'The room must recover after missing, duplicate and reordered frames.',
    },
  },
  settle: async ({ surface }) => {
    if (
      surface.samples.backlog === undefined &&
      surface.samples.prior === undefined
    )
      await pauseRaceForEverybody(surface);
  },
  invariants: [
    {
      id: 'live-delivery.viewers-recover',
      contract:
        'After delivery recovers, all three views agree with the room without rewinding or counting a control twice.',
      domain: 'recovery',
      guarantee: 'recovery',
      scope: 'the three devices and the room',
      timing: 'settled',
      severity: 'high',
      evidence:
        'the committed race, each displayed distance and the controls applied',
      basis:
        'libs/game-session-harness-ts/tests/live-network-regression.test.ts',
      trust: 'proven',
      needs: ['virtualTime'],
      check: ({ surface, timeline }) => {
        return checkDelivery(
          surface,
          timeline.some(
            ({ action }) =>
              action === raceTogether.name || action === impairNetwork.name
          )
        );
      },
    },
  ],
  observe: (s) => ({
    positions: [...s.positions.values()],
    stale: [...s.stale.values()],
    errors: s.errors.length,
  }),
  maxSteps: 4,
});
