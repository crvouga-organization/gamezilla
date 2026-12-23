import { connectRoomSimulation } from '@libs/game-session-client-ts/room-simulation-session';
import type { GameRegistration } from '@libs/game-session-shared-ts/game-definition';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  RequestSimulationSnapshot,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { OpenRoomHarnessArgs } from '@pkgs/room-root-harness-ts/api';
import { ROOM_VIRTUAL_RUNTIME } from '@pkgs/room-root-harness-ts/boot';
import { createRoomHarnessRuntime } from '@pkgs/room-root-harness-ts/create-room-harness';
import type { RoomFaultProfile } from '@pkgs/room-root-harness-ts/network';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { decode, networkRace } from './network-race';
import { simulationDeviceRoom } from './simulation-device-room';
import { simulationRoomFixture } from './simulation-room-fixture';
import { virtualFrames } from './simulation-room-presentation';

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
export type RaceInput = {
  readonly epoch: string;
  readonly side: string;
  readonly sequence: number;
  readonly tick: number;
  readonly value: number;
};

export function submitRaceInput(
  { kit }: Pick<NetworkSurface, 'kit'>,
  identity: string,
  { side, ...input }: RaceInput
): void {
  const room = present(kit.clients.get(identity)?.room(), 'a joined room');
  simulationDeviceRoom(room, identity).live.send(
    SubmitSimulationInput({ version: 1, playerId: side, ...input })
  );
}

export type NetworkWindow = {
  readonly faults: RoomFaultProfile;
  readonly hold: boolean;
};

export const impairNetwork = defineAction({
  name: 'impairNetwork',
  act: async (s: NetworkSurface, window: NetworkWindow) => {
    const effects = ['alice', 'bob', 'eve'].map((id) =>
      s.kit.net(id).set(window.faults)
    );
    const hold = window.hold
      ? s.kit.net('eve').set({ toClient: 'hold' })
      : null;
    try {
      present(
        s.connections.get('alice'),
        "s.connections.get('alice')"
      ).replica.control('white', 4);
      present(
        s.connections.get('bob'),
        "s.connections.get('bob')"
      ).replica.control('black', 7);
      await s.kit.scheduler.runFor(480);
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

export const settleNetwork = defineAction({
  name: 'settleNetwork',
  act: (s: NetworkSurface) => pauseRaceForEverybody(s),
});

export const liveNetworkSystem = defineSystem({
  name: 'live-counting-race-network',
  runtimes: [ROOM_VIRTUAL_RUNTIME],
  create: (session) => createNetworkSurface(session, 'race-1'),
  actions: [impairNetwork, settleNetwork],
});
