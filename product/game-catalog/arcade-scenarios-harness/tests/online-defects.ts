import {
  SimulationInputRelayed,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import type { OnlineFault } from '../src/online-match';
import { onlineTarget } from '../src/online-target';
import { REAL_TIME_GAMES } from '../src/targets';

const TICKS_TOO_EARLY = 8;
const LAST_TOLD_TICK = 60;

function onlineDefect(
  id: string,
  { name, breaks }: Pick<KnownDefect, 'name' | 'breaks'>,
  fault: OnlineFault
): KnownDefect {
  const game = present(
    REAL_TIME_GAMES.find(({ shared }) => shared.id === id),
    `${id} is a registered real-time game`
  );
  return {
    name,
    breaks,
    faulty: onlineTarget(game, { fault, suffix: '@defect' }),
    correct: onlineTarget(game),
  };
}

const everySecondTurnEarly: OnlineFault = {
  sends: (message) => {
    if (!SubmitSimulationInput.is(message)) return message;
    const { payload } = message;
    return payload.sequence % 2 === 1
      ? message
      : SubmitSimulationInput({
          ...payload,
          tick: Math.max(0, payload.tick - TICKS_TOO_EARLY),
        });
  },
};

const everySecondNumberTwice: OnlineFault = {
  sends: (message) => {
    if (!SubmitSimulationInput.is(message)) return message;
    const { payload } = message;
    return payload.sequence % 2 === 1
      ? message
      : SubmitSimulationInput({ ...payload, sequence: payload.sequence - 1 });
  },
};

const nobodyHearsTheOthers: OnlineFault = {
  tells: (message) => (SimulationInputRelayed.is(message) ? null : message),
};

const everybodyHearsALaterMoment: OnlineFault = {
  tells: (message) =>
    SimulationInputRelayed.is(message)
      ? SimulationInputRelayed({
          ...message.payload,
          tick: message.payload.tick + 1,
        })
      : message,
};

const positionsStopComing: OnlineFault = {
  tells: (message) =>
    SimulationStateChanged.is(message) && message.payload.tick > LAST_TOLD_TICK
      ? null
      : message,
};

export const ONLINE_DEFECTS: readonly KnownDefect[] = [
  onlineDefect(
    'light-cycles',
    {
      name: 'a device that plans every second turn too early',
      breaks: 'online.steering-counts-in-order',
    },
    everySecondTurnEarly
  ),
  onlineDefect(
    'pong',
    {
      name: 'a device that gives a new turn the number of the one before',
      breaks: 'online.steering-counts-in-order',
    },
    everySecondNumberTwice
  ),
  onlineDefect(
    'pong',
    {
      name: 'a server that tells nobody what the players steer',
      breaks: 'online.predictions-come-true',
    },
    nobodyHearsTheOthers
  ),
  onlineDefect(
    'light-cycles-4',
    {
      name: 'a server that names a later moment for what a player steered',
      breaks: 'online.predictions-come-true',
    },
    everybodyHearsALaterMoment
  ),
  onlineDefect(
    'pong',
    {
      name: 'a device that forgets the moment on its screen on coming back',
      breaks: 'online.time-on-screen-never-runs-back',
    },
    { startsAnew: true }
  ),
  onlineDefect(
    'light-cycles-3',
    {
      name: 'a server that stops telling the position',
      breaks: 'online.everybody-ends-up-in-the-same-game',
    },
    positionsStopComing
  ),
];
