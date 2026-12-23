import type { RaceRoomModule } from '@libs/game-session-harness-ts/live-network-system';
import type { RaceState } from '@libs/game-session-harness-ts/network-race';
import {
  decode,
  defineRace,
  networkRace,
} from '@libs/game-session-harness-ts/network-race';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import {
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
} from '@libs/spaces-shared-ts/space-device-control';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import type { LiveRoomPorts } from '@pkgs/room-root-shared-ts/runtime';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { RACE_PLAYERS } from '../src/race-record';
import { LIVE_GAMES_TARGET, raceTarget } from '../src/race-target';
import type { RaceParts } from '../src/race-world';
import { passingOn, withRuntime } from '../src/race-world';

type FaultyRace = {
  readonly name: string;
  readonly breaks: string;
  readonly parts: RaceParts;
};

function withPorts(
  module: RaceRoomModule,
  faulty: (ports: LiveRoomPorts) => Partial<LiveRoomPorts>
): RaceRoomModule {
  return withRuntime(
    module,
    (start) => (ports) => start({ ...ports, ...faulty(ports) })
  );
}

function ownerOf(side: string): string | null {
  return side === 'white' || side === 'black' ? RACE_PLAYERS[side] : null;
}

function anybodySteers(module: RaceRoomModule): RaceRoomModule {
  return withRuntime(module, (start) => (ports) => {
    const runtime = passingOn(start(ports));
    const room: { state: RoomState } = { state: module.initial() };
    return {
      ...runtime,
      stateChanged: (state) => {
        room.state = state;
        runtime.stateChanged(state);
      },
      receiveSignal: (signal, identity, actor) => {
        const { payload } = signal;
        const input = SpaceDeviceCommand.is(payload)
          ? payload.payload.command
          : payload;
        const owner = SubmitSimulationInput.is(input)
          ? ownerOf(input.payload.playerId)
          : null;
        const control = SpaceDeviceControlAttr.controls.from(room.state)[
          owner ?? ''
        ];
        if (owner === null || control === undefined)
          return runtime.receiveSignal(signal, identity, actor);
        const { clientId, token } = control;
        return runtime.receiveSignal(
          {
            ...signal,
            clientId,
            payload: SpaceDeviceCommand({ clientId, token, command: input }),
          },
          owner,
          { ...actor, id: owner, clientId }
        );
      },
    };
  });
}

const { codec } = present(
  networkRace.registration.simulation,
  'the race runs on its own'
);

function sendingAnother(
  module: RaceRoomModule,
  change: (race: RaceState, epoch: string) => RaceState
): RaceRoomModule {
  return withPorts(module, ({ broadcast }) => ({
    broadcast: (payload, audience) => {
      const race = SimulationStateChanged.is(payload)
        ? decode(payload.payload.state)
        : null;
      if (race === null || !SimulationStateChanged.is(payload))
        return broadcast(payload, audience);
      broadcast(
        SimulationStateChanged({
          ...payload.payload,
          state: codec.encode(change(race, payload.payload.epoch)),
        }),
        audience
      );
    },
  }));
}

function repeatsAfterARestart(module: RaceRoomModule): RaceRoomModule {
  const starts = new Map<string, number>();
  return sendingAnother(module, (race, epoch) => {
    const [game, start] = epoch.split(':');
    const run = `${String(game)}:${String(start)}`;
    const known = starts.get(run) ?? race.inputs.length;
    starts.set(run, known);
    const earlier = race.inputs.slice(0, known);
    return {
      ...race,
      inputs: [...earlier, ...earlier.slice(-1), ...race.inputs.slice(known)],
    };
  });
}

const RACE_THAT_SLIPS_BACK = defineRace({
  interpolate: (previous) => previous,
  settle: () => ({ distance: 0, luck: 0, inputs: [] }),
});

function revivedByAnything(module: RaceRoomModule): RaceRoomModule {
  return {
    ...module,
    reduce: (state, event) => {
      const before = GameSessionsAttr.from(state).current;
      const next = module.reduce(state, event);
      const { current, history } = GameSessionsAttr.from(next);
      if (current === null || before?.status !== 'completed') return next;
      return {
        ...next,
        ...GameSessionsAttr({
          current: { ...current, status: 'active' },
          history,
        }),
      };
    },
  };
}

function hearsTwice(module: RaceRoomModule): RaceRoomModule {
  return withRuntime(module, (start) => (ports) => {
    const runtime = passingOn(start(ports));
    return {
      ...runtime,
      receiveSignal: async (signal, identity, actor) => {
        await runtime.receiveSignal(signal, identity, actor);
        return runtime.receiveSignal(signal, identity, actor);
      },
    };
  });
}

function saysTwice(module: RaceRoomModule): RaceRoomModule {
  return withPorts(module, ({ broadcast }) => ({
    broadcast: (payload, audience) => {
      broadcast(payload, audience);
      broadcast(payload, audience);
    },
  }));
}

function forgetsOnce(module: RaceRoomModule): RaceRoomModule {
  const memory = { events: 0 };
  return {
    ...module,
    reduce: (state, event) => {
      memory.events += 1;
      return memory.events % 9 === 0 ? state : module.reduce(state, event);
    },
  };
}

const FAULTY_RACES: readonly FaultyRace[] = [
  {
    name: 'lets anybody steer any side',
    breaks: 'live-games.only-chosen-inputs-count',
    parts: { module: anybodySteers },
  },
  {
    name: 'counts the latest input twice',
    breaks: 'live-games.input-takes-effect-once',
    parts: {
      module: (module) =>
        sendingAnother(module, (race) => ({
          ...race,
          inputs: [...race.inputs, ...race.inputs.slice(-1)],
        })),
    },
  },
  {
    name: 'counts the latest input again when the room comes back',
    breaks: 'live-games.input-takes-effect-once',
    parts: { module: repeatsAfterARestart },
  },
  {
    name: 'only says it stored the race',
    breaks: 'live-games.confirmed-race-is-kept',
    parts: {
      module: (module) =>
        withPorts(module, () => ({
          saveLiveState: () => Promise.resolve(true),
        })),
    },
  },
  {
    name: 'slips back on screen after a correction',
    breaks: 'live-games.shown-race-never-runs-backwards',
    parts: { game: RACE_THAT_SLIPS_BACK },
  },
  {
    name: 'is revived by the next event after its end',
    breaks: 'live-games.finished-stays-finished',
    parts: { module: revivedByAnything },
  },
  {
    name: 'ends after five seconds of absence',
    breaks: 'live-games.result-is-earned',
    parts: {
      module: (module) =>
        withPorts(module, ({ clock }) => ({
          clock: { ...clock, now: () => clock.now() - 25_000 },
        })),
    },
  },
  {
    name: 'sends everything twice',
    breaks: 'live-games.each-moment-is-sent-once',
    parts: { module: saysTwice },
  },
  {
    name: 'answers every question twice',
    breaks: 'live-games.one-answer-per-question',
    parts: { module: hearsTwice },
  },
  {
    name: 'overlooks an event now and then',
    breaks: 'live-games.room-keeps-its-log',
    parts: { module: forgetsOnce },
  },
  {
    name: 'leaves the watcher out',
    breaks: 'live-games.viewers-agree-after-recovery',
    parts: {
      module: (module) =>
        withPorts(module, ({ broadcast }) => ({
          broadcast: (payload, audience = Object.values(RACE_PLAYERS)) =>
            broadcast(
              payload,
              audience.filter((viewer) => viewer !== 'eve')
            ),
        })),
    },
  },
];

export const RACE_DEFECTS: readonly KnownDefect[] = FAULTY_RACES.map(
  ({ parts, ...known }) => ({
    ...known,
    faulty: raceTarget(parts),
    correct: LIVE_GAMES_TARGET,
  })
);
