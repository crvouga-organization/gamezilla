import { expect, test } from 'bun:test';
import { pongArenaGeometry } from '@libs/pong-shared-ts/pong-arena';
import { bounceFromBumper } from '@libs/pong-shared-ts/pong-arena-collisions';
import { pongBot } from '@libs/pong-shared-ts/pong-bot';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { createPongInterpolation } from '@libs/pong-shared-ts/pong-interpolation';
import {
  initialPongState,
  type PongState,
} from '@libs/pong-shared-ts/pong-state';
import { configurePong } from '@libs/pong-shared-ts/pong-variant';
import { present } from '@pkgs/assert-root-shared-ts/present';

const config = pongConfig();

function playingState(choices?: string): PongState {
  const base = initialPongState(config, () => 0.5);
  const configured =
    choices === undefined
      ? base
      : present(configurePong(base, choices), choices);
  return {
    ...configured,
    phase: 'playing',
    countdown: 0,
  };
}

test('bounceFromBumper handles degenerate zero-distance and zero-velocity inputs', () => {
  const bumper = present(
    pongArenaGeometry('bumpers', config).bumpers[0],
    'first bumper'
  );
  const centeredRight = bounceFromBumper(
    { x: bumper.x, y: bumper.y, vx: 300, vy: 0 },
    bumper,
    config
  );
  expect(centeredRight.x).toBeLessThan(bumper.x);
  expect(Math.hypot(centeredRight.vx, centeredRight.vy)).toBeGreaterThan(300);

  const centeredLeft = bounceFromBumper(
    { x: bumper.x, y: bumper.y, vx: -300, vy: 0 },
    bumper,
    config
  );
  expect(centeredLeft.x).toBeGreaterThan(bumper.x);

  const stationary = bounceFromBumper(
    { x: bumper.x, y: bumper.y, vx: 0, vy: 0 },
    bumper,
    config
  );
  expect(Math.abs(stationary.vx)).toBeGreaterThan(0);
});

test('pongBot prioritizes urgent arcade extra balls and ignores stationary extra balls', () => {
  const base = playingState('powers=standard');
  const variant = present(base.variant, 'arcade variant');
  const arcade = present(variant.arcade, 'arcade state');
  const leftBot = pongBot(config, 'left', 'hard');
  const rightBot = pongBot(config, 'right', 'hard');
  const ctx = {
    tick: 1,
    deltaMs: 1000 / config.tickRate,
    elapsedMs: 0,
    random: () => 0.5,
  };

  const urgentExtraState: PongState = {
    ...base,
    ball: { x: 900, y: 120, vx: -300, vy: 0 },
    variant: {
      ...variant,
      arcade: {
        ...arcade,
        active: 'split',
        remaining: 60,
        extra: { x: 250, y: 680, vx: -600, vy: 0, cooldown: 0 },
      },
    },
  };
  const aimExtra = leftBot(urgentExtraState, ctx);
  expect(aimExtra.kind).toBe('target');
  if (aimExtra.kind === 'target') expect(aimExtra.target).toBeGreaterThan(0.6);

  const stationaryExtraState: PongState = {
    ...base,
    ball: { x: 900, y: 200, vx: 500, vy: 0 },
    variant: {
      ...variant,
      arcade: {
        ...arcade,
        active: 'split',
        remaining: 60,
        extra: { x: 950, y: 700, vx: 0, vy: 100, cooldown: 0 },
      },
    },
  };
  const aimMain = rightBot(stationaryExtraState, ctx);
  expect(aimMain.kind).toBe('target');
  if (aimMain.kind === 'target') expect(aimMain.target).toBeLessThan(0.45);
});

test('createPongInterpolation folds wall and paddle bounces across intermediate fractions', () => {
  const interpolate = createPongInterpolation(config);
  const base = playingState();

  const beforeWall: PongState = {
    ...base,
    ball: { x: 600, y: config.height - 25, vx: 400, vy: 500 },
    feedback: { ...base.feedback, walls: 0, paddles: 0 },
  };
  const afterWall: PongState = {
    ...base,
    ball: { x: 620, y: config.height - 30, vx: 400, vy: -500 },
    feedback: { ...base.feedback, walls: 1, paddles: 0 },
  };
  const midWall = interpolate(beforeWall, afterWall, 0.5);
  expect(midWall.ball.y).toBeGreaterThanOrEqual(config.ballRadius);
  expect(midWall.ball.y).toBeLessThanOrEqual(config.height - config.ballRadius);

  const beforeDoubleWall: PongState = {
    ...base,
    ball: { x: 600, y: 40, vx: 400, vy: -500 },
    feedback: { ...base.feedback, walls: 0, paddles: 0 },
  };
  const afterDoubleWall: PongState = {
    ...base,
    ball: { x: 620, y: 50, vx: 400, vy: -500 },
    feedback: { ...base.feedback, walls: 2, paddles: 0 },
  };
  const midDouble = interpolate(beforeDoubleWall, afterDoubleWall, 0.75);
  expect(midDouble.feedback.walls).toBeGreaterThanOrEqual(0);

  const beforePaddle: PongState = {
    ...base,
    ball: { x: 90, y: 400, vx: -500, vy: 100 },
    feedback: { ...base.feedback, walls: 0, paddles: 0 },
  };
  const afterPaddle: PongState = {
    ...base,
    ball: { x: 110, y: 410, vx: 500, vy: 100 },
    feedback: { ...base.feedback, walls: 0, paddles: 1 },
  };
  const midPaddle = interpolate(beforePaddle, afterPaddle, 0.6);
  expect(midPaddle.ball.x).toBeGreaterThanOrEqual(config.ballRadius);
  expect(interpolate(beforePaddle, afterPaddle, 1).feedback.paddles).toBe(1);
});
