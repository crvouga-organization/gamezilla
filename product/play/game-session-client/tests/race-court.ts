import { present } from '@platform/assert-shared/present';
import type { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createHarnessFrames } from '@platform/clock-shared/harness-frames';
import {
  connectSimulationPresentation,
  type SimulationPresentation,
} from '@product/game-session-client/simulation-presentation-session';
import {
  RequestSimulationSnapshot,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import { raceGame } from './reference-race-game';

type Options = Parameters<typeof connectSimulationPresentation>[0];
type Receive = Parameters<Options['subscribeSignal']>[0];
type HarnessTime = ReturnType<typeof createHarnessClock>;

export type RaceCourtOptions = {
  readonly generation: () => string;
  readonly isReady: () => boolean;
  readonly gameId?: string;
  readonly accepted?: () => void;
  readonly requests?: string[];
  readonly inputs?: number[];
  readonly sent?: unknown[];
  readonly changed?: (view: SimulationPresentation) => void;
  readonly simulation?: Options['simulation'];
  readonly watching?: () => boolean;
  readonly framed?: (intervalMs: number) => void;
};

export function connectRaceCourt(time: HarnessTime, options: RaceCourtOptions) {
  const listeners: { receive: Receive; roomChanged: () => void } = {
    receive: () => {},
    roomChanged: () => {},
  };
  let frameRequests = 0;
  const frames = createHarnessFrames(time);
  const countedFrames = {
    ...frames,
    request: (callback: (at: number) => void) => {
      frameRequests++;
      return frames.request(callback);
    },
  };
  const connection = connectSimulationPresentation({
    ...(options.gameId !== undefined && { gameId: options.gameId }),
    accepted: options.accepted,
    watching: options.watching ?? (() => false),
    ...(options.framed === undefined ? {} : { framed: options.framed }),
    simulation:
      options.simulation ??
      present(
        raceGame.registration.simulation,
        'raceGame.registration.simulation'
      ),
    ...time,
    frames: countedFrames,
    generation: options.generation,
    isReady: options.isReady,
    send: (message) => {
      options.sent?.push(message);
      if (RequestSimulationSnapshot.is(message))
        options.requests?.push(options.generation());
      if (SubmitSimulationInput.is(message))
        options.inputs?.push(message.payload.tick);
      return 'race-signal';
    },
    subscribeSignal: (listener) => {
      listeners.receive = listener;
      return () => {};
    },
    subscribeRoom: (listener) => {
      listeners.roomChanged = listener;
      return () => {};
    },
    measure: () => {},
    changed: options.changed ?? (() => {}),
  });
  return { connection, listeners, frameRequests: () => frameRequests };
}
