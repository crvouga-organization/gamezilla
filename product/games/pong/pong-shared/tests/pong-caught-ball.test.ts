import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { arenaRests, PONG_ARENAS } from '@product/pong-shared/pong-arena';
import { pongConfig } from '@product/pong-shared/pong-config';
import {
  pongPositionCodec as codec,
  pongGameShared,
} from '@product/pong-shared/pong-game';
import type { PongState } from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';

const config = pongConfig();
const step = createPongStep(config);
const { rules } = pongGameShared.registration;
const LONGEST_FLIGHT_S = 11;

function court(arena: string): PongState {
  const setup = present(rules.configuration, 'configuration');
  const position = present(
    setup.apply(rules.initial(), `arena=${arena}`),
    arena
  );
  const start = present(codec.decode(position), 'configured Pong state');
  const aside = { ...start.paddles.left, y: config.paddleHeight / 2 };
  return {
    ...start,
    phase: 'playing',
    countdown: 0,
    paddles: { left: aside, right: aside },
    feedback: { ...start.feedback, serves: 1 },
  };
}

function flying(
  start: PongState,
  flight: { readonly speed: number; readonly y: number; readonly slope: number }
): PongState {
  const horizontal = flight.speed / Math.sqrt(1 + flight.slope * flight.slope);
  return {
    ...start,
    ball: {
      x: config.paddleInset + 20,
      y: flight.y,
      vx: horizontal,
      vy: horizontal * flight.slope,
    },
  };
}

function* ticksOf(start: PongState): Generator<PongState> {
  let state = start;
  for (let tick = 1; tick <= LONGEST_FLIGHT_S * config.tickRate; tick++) {
    state = step(state, [], {
      tick,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: (tick * 1000) / config.tickRate,
      random: () => 0.3,
    });
    yield state;
  }
}

const reachesAPlayer = (start: PongState): boolean => {
  for (const { feedback } of ticksOf(start))
    if (feedback.paddles > 0 || feedback.points > 0) return true;
  return false;
};

// regression: ball-caught-by-portals
test('a ball that the portals throw in a circle gets out of it', () => {
  const start = flying(court('portals'), { speed: 480, y: 108, slope: -1.1 });
  const seen = [...ticksOf(start)];
  const caught = present(
    seen.find(({ variant }) => arenaRests(variant?.obstacles ?? 0)),
    'a ball in a circle'
  );
  expect(caught.feedback).toMatchObject({ paddles: 0, points: 0 });
  expect(codec.decode(codec.encode(caught))).toEqual(caught);
  expect(reachesAPlayer(start)).toBe(true);
});

test.each([...PONG_ARENAS])(
  'every flight on the %s court reaches a player',
  (arena) => {
    const start = court(arena);
    for (const speed of [480, 720, 1080])
      for (let y = 20; y <= 780; y += 40)
        for (let slope = -1.2; slope <= 1.2; slope += 0.15) {
          const flight = { speed, y, slope };
          expect([flight, reachesAPlayer(flying(start, flight))]).toEqual([
            flight,
            true,
          ]);
        }
  }
);

test('the arena acts again once a paddle has returned the ball', () => {
  const start = court('bumpers');
  const variant = { ...present(start.variant, 'bumpers'), obstacles: 9 };
  const toTheLeft = {
    ...start,
    variant,
    ball: {
      x: config.paddleInset + 40,
      y: config.paddleHeight / 2,
      vx: -480,
      vy: 0,
    },
  };
  const returned = [...ticksOf(toTheLeft)].find(
    ({ feedback }) => feedback.paddles > 0
  );
  expect(returned?.variant?.obstacles).toBeUndefined();
});
