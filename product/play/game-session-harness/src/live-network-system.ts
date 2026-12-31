import { present } from '@platform/assert-shared/present';
import type { HarnessFrames } from '@platform/clock-shared/harness-frames';
import { createHarnessFrames } from '@platform/clock-shared/harness-frames';
import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { Message } from '@platform/message-shared/message';
import type { OpenRoomHarnessArgs } from '@platform/room-harness/api';
import { ROOM_VIRTUAL_RUNTIME } from '@platform/room-harness/boot';
import { watchRoomInjections } from '@platform/room-harness/connection-faults';
import { createRoomHarnessRuntime } from '@platform/room-harness/create-room-harness';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { connectRoomSimulation } from '@product/game-session-client/room-simulation-session';
import type { GameRegistration } from '@product/game-session-shared/game-definition';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import {
  RequestSimulationSnapshot,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import {
  type Delivery,
  playThroughPartition,
  raceControls,
  restartRace,
  retrySnapshots,
} from './delivery-actions';
import {
  DELIVERY_WINDOW,
  IMPAIRMENTS,
  type NetworkWindow,
  roomFallsQuiet,
  SLOWEST_DELIVERY_MS,
  watchDelivery,
} from './delivery-window';
import { checkDelivery } from './network-observations';
import { decode, networkRace } from './network-race';
import { simulationDeviceRoom } from './simulation-device-room';
import { simulationRoomFixture } from './simulation-room-fixture';

export { submitRaceInput } from './delivery-actions';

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

export type DisplayFrames = HarnessFrames;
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

function hearingOf(
  identity: string,
  observed: ReturnType<typeof networkObservations>,
  options: LiveNetworkOptions
): Pick<
  Parameters<typeof connectRoomSimulation>[0],
  'accepted' | 'changed' | 'failed'
> {
  return {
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
  };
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
    const screen = createHarnessFrames({
      clock: session.scheduler.clock,
      timers: session.ports.timers,
    });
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
      ...hearingOf(identity, observed, options),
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
    const affected = watchDelivery(s, window);
    const effects = RACE_VIEWERS.map((id) => s.kit.net(id).set(window.faults));
    const hold = window.hold
      ? s.kit.net('eve').set({ toClient: 'hold' })
      : null;
    try {
      await playRace(s);
      if (affected()) s.kit.faultFired('impairNetwork', [window]);
    } finally {
      hold?.restore();
      for (const effect of effects) effect.restore();
    }
    await s.kit.drain();
  },
});

const SCREEN_REFRESH_MS = 20;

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
  await kit.runFor(SCREEN_REFRESH_MS);
}

export function liveDeliverySystem(
  parts: Pick<LiveNetworkOptions, 'module'> = {}
): SystemDefinition<Delivery>['system'] {
  return defineSystem<Delivery, { id: string }>({
    name: 'live-counting-race-network',
    runtimes: [ROOM_VIRTUAL_RUNTIME],
    args: { id: 'race-1' },
    create: async (session, { id }) => ({
      ...(await createNetworkSurface(session, id, {
        ...parts,
        room: { carryOnAfterMs: SLOWEST_DELIVERY_MS },
      })),
      samples: { replies: [] },
    }),
    actions: [
      raceTogether,
      impairNetwork,
      playThroughPartition,
      restartRace,
      retrySnapshots,
    ],
  });
}

export const LIVE_DELIVERY: SystemDefinition<Delivery> = {
  id: 'services/live-delivery',
  title: 'Live game delivery over lossy, unordered links',
  domain: 'multiplayer',
  sources: [
    'product/play/game-session-client',
    'product/play/game-session-shared',
    'product/play/game-simulation-shared',
    'platform/room/room-server',
  ],
  mechanisms: ['invariant', 'fault-injection'],
  simulation:
    'Two players and a watcher use the production room and replica with virtual display frames. In-memory datagrams may be lost, held, duplicated or reordered.',
  system: liveDeliverySystem(),
  watchFaults: watchRoomInjections<Delivery>(
    {
      impairNetwork: () => IMPAIRMENTS.map((window) => [window]),
    },
    { seededNetwork: ['impairNetwork'] }
  ),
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
    await roomFallsQuiet(surface);
    await surface.kit.runFor(SCREEN_REFRESH_MS);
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
        'product/play/game-session-harness/tests/live-network-regression.test.ts',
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
};

export const LIVE_DELIVERY_TARGET = systemTarget(LIVE_DELIVERY);
