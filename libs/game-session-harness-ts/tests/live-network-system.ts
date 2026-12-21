import { connectRoomSimulation } from '@libs/game-session-client-ts/room-simulation-session';
import { simulationRoomFixture } from '@libs/game-session-harness-ts/simulation-room-fixture';
import { virtualFrames } from '@libs/game-session-harness-ts/simulation-room-presentation';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  RequestSimulationSnapshot,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { ROOM_VIRTUAL_RUNTIME } from '@pkgs/room-root-harness-ts/boot';
import { createRoomHarnessRuntime } from '@pkgs/room-root-harness-ts/create-room-harness';
import type { RoomFaultProfile } from '@pkgs/room-root-harness-ts/network';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { simulationDeviceRoom } from '../src/simulation-device-room';
import { decode, networkRace } from './network-race';

function networkObservations() {
  return {
    positions: new Map<string, string | null>(),
    distances: new Map<string, number[]>(),
    stale: new Map<string, boolean>(),
    snapshots: new Map<string, SimulationSnapshotPayload>(),
    errors: new Array<unknown>(),
  };
}

export async function createNetworkSurface(session: Session, id: string) {
  const kit = await createRoomHarnessRuntime({
    session,
    module: simulationRoomFixture(
      { game: networkRace, id, viewers: ['eve'] },
      session.ports.clock,
      session.ports.random
    ),
    topic: 'space:' + id,
  });
  Object.assign(session, { waitForIdle: kit.drain });
  const observed = networkObservations();
  const connections = new Map<
    string,
    ReturnType<typeof connectRoomSimulation>
  >();
  const rules = createTurnGames([networkRace.registration]);
  for (const identity of ['alice', 'bob', 'eve']) {
    const client = await kit.addClient({ id: identity });
    await kit.drain();
    const room = present(client.room(), 'client.room()');
    const game = present(
      GameSessionsAttr.from(room.state.read()).current,
      'GameSessionsAttr.from(room.state.read()).current'
    );
    const connection = connectRoomSimulation({
      room: simulationDeviceRoom(room, identity),
      game,
      owner: identity,
      clientId: identity,
      rules,
      clock: session.ports.clock,
      timers: session.ports.timers,
      frames: virtualFrames(session.ports),
      createId: session.ports.createId,
      accepted: (message) => {
        if (SimulationStateChanged.is(message))
          observed.snapshots.set(identity, message.payload);
      },
      changed: (next) => {
        observed.positions.set(identity, next.position);
        observed.stale.set(identity, next.stale);
        const state = next.position === null ? null : decode(next.position);
        if (state === null || next.paused) return;
        const history = observed.distances.get(identity) ?? [];
        history.push(state.distance);
        observed.distances.set(identity, history);
      },
      failed: (error) => observed.errors.push(error),
    });
    connections.set(identity, connection);
    session.onDispose(connection.dispose);
  }
  await kit.drain();
  return { session, kit, connections, ...observed };
}
export type NetworkSurface = Awaited<ReturnType<typeof createNetworkSurface>>;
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

export const settleNetwork = defineAction({
  name: 'settleNetwork',
  act: async (s: NetworkSurface) => {
    await s.kit.runFor(200);
    await s.kit.server.setAvailability(false);
    await s.kit.drain();
    for (const client of s.kit.clients.values())
      present(client.room(), 'client.room()').live.send(
        RequestSimulationSnapshot({ version: 1 })
      );
    await s.kit.runFor(20);
  },
});

export const liveNetworkSystem = defineSystem({
  name: 'live-counting-race-network',
  runtimes: [ROOM_VIRTUAL_RUNTIME],
  create: (session) => createNetworkSurface(session, 'race-1'),
  actions: [impairNetwork, settleNetwork],
});
