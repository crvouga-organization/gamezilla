import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { RoomHarnessRuntime } from '@platform/room-harness/api';
import { ROOM_VIRTUAL_RUNTIME } from '@platform/room-harness/boot';
import { createRoomHarnessRuntime } from '@platform/room-harness/create-room-harness';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { simulationDeviceRoom } from '@product/game-session-harness/simulation-device-room';
import { simulationRoomFixture } from '@product/game-session-harness/simulation-room-fixture';
import {
  RequestSimulationSnapshot,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import {
  pongGameShared,
  pongPositionCodec,
} from '@product/pong-shared/pong-game';
import { PongRoomTraffic } from './pong-room-traffic';

type Peer = {
  readonly replica: SimulationReplica;
  readonly ask: () => void;
  snapshot: SimulationSnapshotPayload | null;
};
type Profile = {
  readonly session: Session;
  readonly kit: RoomHarnessRuntime;
  readonly traffic: PongRoomTraffic;
  readonly peers: ReadonlyMap<string, Peer>;
  readonly spectators: number;
  sample: Awaited<ReturnType<typeof readRoomSample>> | null;
};
const simulation = present(
  pongGameShared.registration.simulation,
  'pongGameShared.registration.simulation'
);

function addPeer(session: Session, kit: RoomHarnessRuntime, id: string): Peer {
  const room = simulationDeviceRoom(
    present(
      present(kit.clients.get(id), 'profile client').room(),
      'profile room'
    ),
    id
  );
  const replica = new SimulationReplica({
    watching: () => false,
    simulation,
    clock: session.ports.clock,
    send: room.live.send.bind(room),
    measure: () => {},
  });
  const ask = () => {
    room.live.send(RequestSimulationSnapshot({ version: 1 }));
  };
  const peer: Peer = { replica, ask, snapshot: null };
  const unsubscribe = room.live.watch((message) => {
    if (!SimulationStateChanged.is(message)) return;
    peer.snapshot = message.payload;
    replica.receive(message, message.payload.epoch);
  });
  session.onDispose(() => {
    unsubscribe();
    replica.reset();
  });
  ask();
  return peer;
}

function profileViewers(spectators: number): string[] {
  if (!Number.isSafeInteger(spectators) || spectators < 0 || spectators > 100)
    throw new Error('Profile spectators must be an integer from 0 to 100');
  assert.inRange(spectators, 0, 100, 'profile spectators must be in 0..100');
  return Array.from({ length: spectators }, (_, i) => `viewer-${i}`);
}

async function createProfile(
  session: Session,
  args: { readonly spectators: number }
): Promise<Profile> {
  const viewers = profileViewers(args.spectators);
  const traffic = new PongRoomTraffic();
  const network = {
    ...session.network,
    send: ((from, to, payload, options) => {
      traffic.record(from, payload);
      session.network.send(from, to, payload, options);
    }) satisfies Session['network']['send'],
  };
  const measuredSession = { ...session, network };
  const kit = await createRoomHarnessRuntime({
    session: measuredSession,
    module: simulationRoomFixture(
      {
        game: pongGameShared,
        id: '8a98babc-6347-4b73-93d4-3462182c338f',
        viewers,
      },
      session.ports.clock,
      session.ports.random
    ),
    topic: 'space:profile',
  });
  session.onDispose(kit.dispose);
  Object.assign(session, { waitForIdle: kit.drain });
  const peers = new Map<string, Peer>();
  for (const id of ['alice', 'bob', ...viewers]) {
    await kit.addClient({ id });
    await kit.drain();
    peers.set(id, addPeer(session, kit, id));
  }
  await kit.drain();
  for (const peer of peers.values()) peer.ask();
  await kit.drain();
  return {
    session,
    kit,
    traffic,
    peers,
    spectators: args.spectators,
    sample: null,
  };
}

async function advanceProfile(s: Profile, ms: number): Promise<void> {
  assert.positive(
    simulation.timing.tickRate,
    'pong simulation tickRate must be positive'
  );
  const frames = Math.ceil((ms * simulation.timing.tickRate) / 1000);
  for (let frame = 0; frame < frames; frame++) {
    present(s.peers.get('alice'), "s.peers.get('alice')").replica.pump();
    present(s.peers.get('bob'), "s.peers.get('bob')").replica.pump();
    await s.kit.runFor(1000 / simulation.timing.tickRate);
  }
}

async function readRoomSample(
  s: Profile,
  start: { readonly at: number; readonly tick: number; readonly events: number }
) {
  const snapshot = present(
    present(s.peers.get('alice'), "s.peers.get('alice')").snapshot,
    "s.peers.get('alice')!.snapshot"
  );
  const recovery = await s.kit.storage.loadLiveState(s.kit.topic);
  const events = await s.kit.storage.loadEventsAfter(s.kit.topic, 0);
  return {
    spectators: s.spectators,
    peers: s.peers.size,
    virtualMs: s.session.ports.clock.now() - start.at,
    publishedTickDelta: snapshot.tick - start.tick,
    traffic: s.traffic.read(),
    durableEventsAdded: events.length - start.events,
    liveStateBytes: new TextEncoder().encode(JSON.stringify(recovery))
      .byteLength,
    endingState: pongPositionCodec.decode(snapshot.state),
    acknowledgments: snapshot.acknowledged,
  };
}

export const primePongProfile = defineAction({
  name: 'primePongProfile',
  act: async (s: Profile) => {
    if (
      !present(s.peers.get('alice'), "s.peers .get('alice')").replica.control(
        'white',
        { kind: 'target', target: 0.35 }
      ) ||
      !present(s.peers.get('bob'), "s.peers .get('bob')").replica.control(
        'black',
        { kind: 'target', target: 0.65 }
      )
    )
      throw new Error('Profile controls are not ready');
    await advanceProfile(s, 4000);
  },
});

export const samplePongRoom = defineAction({
  name: 'samplePongRoom',
  act: async (s: Profile, ms: number) => {
    if (!Number.isSafeInteger(ms) || ms < 1000 || ms > 10_000)
      throw new Error(
        'Profile window must be an integer from 1000 to 10000 ms'
      );
    const events = await s.kit.storage.loadEventsAfter(s.kit.topic, 0);
    const start = {
      at: s.session.ports.clock.now(),
      tick: present(
        present(s.peers.get('alice'), "s.peers.get('alice')").snapshot,
        "s.peers.get('alice')!.snapshot"
      ).tick,
      events: events.length,
    };
    s.traffic.reset();
    await advanceProfile(s, ms);
    s.sample = await readRoomSample(s, start);
  },
});

export const pongRoomProfile = defineSystem({
  name: 'pong-room-profile',
  args: { spectators: 0 },
  runtimes: [ROOM_VIRTUAL_RUNTIME],
  create: createProfile,
  actions: [primePongProfile, samplePongRoom],
});
export const readPongRoomProfile = (s: Profile) => s.sample;
