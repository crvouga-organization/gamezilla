import { present } from '@platform/assert-shared/present';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { NEARBY } from '@platform/room-harness/connection-faults';
import type { RoomHarness } from '@platform/room-harness/harness';
import type { LiveRoomPorts } from '@platform/room-shared/runtime';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type {
  DisplayFrames,
  NetworkSurface,
  RaceRoomModule,
} from '@product/game-session-harness/live-network-system';
import { createNetworkSurface } from '@product/game-session-harness/live-network-system';
import {
  passingOn,
  withRuntime,
} from '@product/game-session-harness/room-module-changes';
import type { GameRegistration } from '@product/game-session-shared/game-definition';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import type { RaceLoops } from './race-loops';
import { createRaceLoops } from './race-loops';
import type { RaceRecord } from './race-record';
import { createRaceRecord } from './race-record';

export type RaceWorld = RoomHarness & {
  readonly race: Omit<NetworkSurface, 'session' | 'kit'>;
  readonly record: RaceRecord;
  readonly loops: RaceLoops;
};

const UNDER_WAY_MS = 400;

export type RaceParts = {
  readonly game?: GameRegistration;
  readonly module?: (production: RaceRoomModule) => RaceRoomModule;
  readonly alarmTimers?: (production: Timers) => Timers;
  readonly framesOf?: (production: DisplayFrames) => DisplayFrames;
};

function listening(
  broadcast: LiveRoomPorts['broadcast'],
  record: RaceRecord
): LiveRoomPorts['broadcast'] {
  return (payload, audience) => {
    if (SimulationStateChanged.is(payload)) {
      const { epoch, revision } = payload.payload;
      record.sent(`${epoch} #${String(revision)}`, audience);
    }
    broadcast(payload, audience);
  };
}

function recorded(
  module: RaceRoomModule,
  clock: Clock,
  { record, loops }: Pick<RaceWorld, 'record' | 'loops'>
): RaceRoomModule {
  return withRuntime(module, (start) => (ports) => {
    const runtime = passingOn(
      start({
        ...ports,
        timers: loops.watched('room', ports.timers),
        broadcast: listening(ports.broadcast, record),
      })
    );
    return {
      ...runtime,
      receiveSignal: (signal, identity, actor) => {
        if (RequestSimulationSnapshot.is(signal.payload))
          record.asked(identity);
        return runtime.receiveSignal(signal, identity, actor);
      },
      presenceChanged: (actors) => {
        const people = actors.map(({ id }) => id);
        record.present(people, clock.now());
        loops.present(people);
        runtime.presenceChanged(actors);
      },
      stateChanged: (state) => {
        record.committed(state, clock.now());
        runtime.stateChanged(state);
      },
      dispose: () => {
        record.present([], clock.now());
        runtime.dispose();
      },
    };
  });
}

export async function openRaceWorld(
  session: Session,
  {
    module = (production) => production,
    alarmTimers = (production) => production,
    framesOf = (production) => production,
    ...parts
  }: RaceParts = {}
): Promise<RaceWorld> {
  const record = createRaceRecord();
  const loops = createRaceLoops();
  const { clock, timers } = session.ports;
  const opened: { race: NetworkSurface | null } = { race: null };
  const { kit, ...race } = await createNetworkSurface(session, 'race-1', {
    ...parts,
    room: {
      delivery: 'socket',
      healthyNetwork: NEARBY,
      carryOnAfterMs: 0,
      alarmTimers: alarmTimers(loops.watched('alarm', timers)),
    },
    timersOf: (viewer) => loops.watched(viewer, timers),
    framesOf: (viewer, screen) =>
      framesOf(loops.watchedScreen(viewer, screen, session.ports)),
    module: (production) =>
      recorded(module(production), clock, { record, loops }),
    accepted: (viewer, { tick, state }) =>
      record.confirmed(viewer, { tick, state }),
    sent: (viewer, message) => {
      if (SubmitSimulationInput.is(message))
        record.steered(viewer, message.payload);
    },
    shown: (viewer, view) => {
      record.shown(viewer, opened.race?.snapshots.get(viewer)?.epoch, view);
    },
  });
  opened.race = { kit, ...race };
  await kit.runFor(UNDER_WAY_MS);
  return {
    session,
    kit,
    clients: kit.clients,
    get server() {
      return kit.server;
    },
    app: {
      module: kit.module,
      domainOpArbs: () => [],
      toPayload: () => {
        throw new Error('a race takes named actions only');
      },
    },
    race,
    record,
    loops,
  };
}

export function raceIn({ kit }: Pick<RaceWorld, 'kit'>): GameSession {
  const { current } = GameSessionsAttr.from(kit.server.getCommittedState());
  return present(current, 'the room holds a race');
}
