import type { DisplayFrames } from '@libs/game-session-harness-ts/live-network-system';
import type { DeviceTimers } from '@libs/realtime-scenarios-harness-ts/space-device-timers';
import { createDeviceTimers } from '@libs/realtime-scenarios-harness-ts/space-device-timers';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { RACE_PLAYERS } from './race-record';

export type RaceLoops = DeviceTimers & {
  readonly watchedScreen: (
    viewer: string,
    screen: DisplayFrames,
    ports: Pick<Session['ports'], 'clock' | 'timers'>
  ) => DisplayFrames;
  readonly present: (people: readonly string[]) => void;
  readonly awaited: () => readonly string[];
};

export function createRaceLoops(): RaceLoops {
  const timers = createDeviceTimers();
  const connected = new Set<string>();
  return {
    ...timers,
    watchedScreen: (viewer, screen, ports) => {
      const frames = timers.watched(viewer, {
        ...ports.timers,
        setTimeout: (draw) => screen.request(draw),
        clearTimeout: (frame) => screen.cancel(Number(frame)),
      });
      return {
        request: (draw) =>
          Number(frames.setTimeout(() => draw(ports.clock.now()), 0)),
        cancel: (frame) => frames.clearTimeout(frame),
      };
    },
    present: (people) => {
      connected.clear();
      for (const person of people) connected.add(person);
    },
    awaited: () =>
      Object.values(RACE_PLAYERS).filter((player) => !connected.has(player)),
  };
}
