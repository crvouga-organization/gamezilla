import type { Timers } from '@platform/clock-shared/types';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { RaceRoomModule } from '@product/game-session-harness/live-network-system';
import {
  passingOn,
  withRuntime,
} from '@product/game-session-harness/room-module-changes';
import { RACE_PLAYERS } from '../src/race-record';
import { LIVE_GAMES_TARGET, raceTarget } from '../src/race-target';
import type { RaceParts } from '../src/race-world';

const LOOP_MS = 1_000;

type FaultyRest = {
  readonly name: string;
  readonly breaks: string;
  readonly parts: RaceParts;
};

function createLoop(timers: Timers) {
  const loop: { timer: unknown } = { timer: null };
  const stop = (): void => {
    if (loop.timer !== null) timers.clearInterval(loop.timer);
    loop.timer = null;
  };
  return {
    stop,
    start: () => {
      stop();
      loop.timer = timers.setInterval(() => undefined, LOOP_MS);
    },
  };
}

function loopingWhen(
  isWanted: (away: number, before: number) => boolean
): (module: RaceRoomModule) => RaceRoomModule {
  return (module) =>
    withRuntime(module, (start) => (ports) => {
      const runtime = passingOn(start(ports));
      const loop = createLoop(ports.timers);
      const known = { away: 0 };
      return {
        ...runtime,
        presenceChanged: (actors) => {
          const people = new Set(actors.map(({ id }) => id));
          const away = Object.values(RACE_PLAYERS).filter(
            (player) => !people.has(player)
          ).length;
          if (away !== known.away) {
            if (isWanted(away, known.away)) loop.start();
            else loop.stop();
          }
          known.away = away;
          runtime.presenceChanged(actors);
        },
        dispose: () => {
          loop.stop();
          runtime.dispose();
        },
      };
    });
}

const FAULTY_RESTS: readonly FaultyRest[] = [
  {
    name: 'keeps looking for a player who left',
    breaks: 'live-games.room-rests-without-play',
    parts: { module: loopingWhen((away) => away > 0) },
  },
  {
    name: 'keeps the alarm for a player who came back',
    breaks: 'live-games.room-rests-without-play',
    parts: {
      alarmTimers: (timers) => ({ ...timers, clearTimeout: () => undefined }),
    },
  },
  {
    name: 'starts another loop for a player who came back',
    breaks: 'live-games.one-loop-each',
    parts: { module: loopingWhen((away, before) => away === 0 && before > 0) },
  },
  {
    name: 'leaves the last screen update waiting after closing',
    breaks: 'live-games.nothing-ticks-after-closing',
    parts: {
      framesOf: (screen) => ({ ...screen, cancel: () => undefined }),
    },
  },
];

export const RACE_RESOURCE_DEFECTS: readonly KnownDefect[] = FAULTY_RESTS.map(
  ({ parts, ...known }) => ({
    ...known,
    faulty: raceTarget(parts),
    correct: LIVE_GAMES_TARGET,
  })
);
