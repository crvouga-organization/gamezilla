import { expect, test } from 'bun:test';
import { pongBot } from '@libs/pong-shared-ts/pong-bot';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { initialPongState } from '@libs/pong-shared-ts/pong-state';
import { curveFlight, freshVariant } from '@libs/pong-shared-ts/pong-variant';

const config = pongConfig();

function tickContext(tick: number, random = () => 0.5) {
  return {
    tick,
    deltaMs: 1000 / config.tickRate,
    elapsedMs: ((tick - 1) * 1000) / config.tickRate,
    random,
  };
}

test('pongBot stops rolling random jitter while in countdown or ball moving away', () => {
  const base = initialPongState(config, () => 0.2);
  for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    const bot = pongBot(config, 'left', difficulty);
    const countdownLow = bot(
      base,
      tickContext(1, () => 0.01)
    );
    const countdownHigh = bot(
      base,
      tickContext(1, () => 0.99)
    );
    expect(countdownLow).toEqual({ kind: 'target', target: 0.5 });
    expect(countdownHigh).toEqual({ kind: 'target', target: 0.5 });

    const awayState = {
      ...base,
      phase: 'playing' as const,
      countdown: 0,
      ball: { x: 600, y: 200, vx: 500, vy: 120 },
    };
    expect(
      bot(
        awayState,
        tickContext(1, () => 0.01)
      )
    ).toEqual({
      kind: 'target',
      target: 0.5,
    });
    expect(
      bot(
        awayState,
        tickContext(1, () => 0.99)
      )
    ).toEqual({
      kind: 'target',
      target: 0.5,
    });
  }
});

test('medium bot computes true mirror bounce reflections rather than attenuated straight lines', () => {
  const bot = pongBot(config, 'left', 'medium');
  const faceX = config.paddleInset + config.paddleWidth / 2 + config.ballRadius;
  const ball = { x: faceX + 520, y: 90, vx: -520, vy: -480 };
  const state = {
    ...initialPongState(config, () => 0.2),
    phase: 'playing' as const,
    countdown: 0,
    ball,
  };
  const decision = bot(
    state,
    tickContext(1, () => 0.5)
  );
  expect(decision.kind).toBe('target');
  if (decision.kind !== 'target') return;
  const dt = (faceX - ball.x) / ball.vx;
  const minY = config.ballRadius;
  const span = config.height - config.ballRadius * 2;
  const raw = ball.y + ball.vy * dt;
  const wrapped = (((raw - minY) % (2 * span)) + 2 * span) % (2 * span);
  const expectedY = minY + (wrapped <= span ? wrapped : 2 * span - wrapped);
  expect(decision.target * config.height).toBeCloseTo(expectedY, 3);
});

test('hard bot accounts for spin curve when predicting curved ball intercept', () => {
  const base = initialPongState(config, () => 0.2);
  const spinVariant = freshVariant({ spin: true, scoring: 'classic' });
  expect(spinVariant).toBeDefined();
  if (spinVariant === undefined) return;
  const faceX = config.paddleInset + config.paddleWidth / 2 + config.ballRadius;
  const spinning = {
    ...base,
    phase: 'playing' as const,
    countdown: 0,
    variant: { ...spinVariant, curve: 2.5 },
    ball: { x: faceX + 480, y: 400, vx: -480, vy: 0 },
  };
  const uncurved = {
    ...spinning,
    variant: { ...spinning.variant, curve: 0 },
  };
  const bot = pongBot(config, 'left', 'hard');
  const curvedMove = bot(
    {
      ...spinning,
      paddles: {
        ...spinning.paddles,
        right: { ...spinning.paddles.right, y: 600 },
      },
    },
    tickContext(1, () => 0.5)
  );
  const flatMove = bot(
    {
      ...uncurved,
      paddles: {
        ...uncurved.paddles,
        right: { ...uncurved.paddles.right, y: 600 },
      },
    },
    tickContext(1, () => 0.5)
  );
  expect(curvedMove.kind).toBe('target');
  expect(flatMove.kind).toBe('target');
  if (curvedMove.kind === 'target' && flatMove.kind === 'target') {
    expect(curvedMove.target).toBeGreaterThan(flatMove.target + 0.05);
  }
  expect(curveFlight(spinning.ball, 2.5, config).vy).toBeGreaterThan(0);
});

test('hard bot aims sharp off-center returns away from opponent and executes spin serves', () => {
  const base = initialPongState(config, () => 0.2);
  const faceX = config.paddleInset + config.paddleWidth / 2 + config.ballRadius;
  const incoming = {
    ...base,
    phase: 'playing' as const,
    countdown: 0,
    ball: { x: faceX + 200, y: 400, vx: -500, vy: 0 },
    paddles: {
      left: { ...base.paddles.left, y: 400 },
      right: { ...base.paddles.right, y: 120 },
    },
  };
  const bot = pongBot(config, 'left', 'hard');
  const sendDown = bot(
    incoming,
    tickContext(1, () => 0.5)
  );
  const sendUp = bot(
    {
      ...incoming,
      paddles: {
        ...incoming.paddles,
        right: { ...incoming.paddles.right, y: 680 },
      },
    },
    tickContext(1, () => 0.5)
  );
  expect(sendDown.kind).toBe('target');
  expect(sendUp.kind).toBe('target');
  if (sendDown.kind === 'target' && sendUp.kind === 'target') {
    expect(sendDown.target * config.height).toBeLessThan(370);
    expect(sendUp.target * config.height).toBeGreaterThan(430);
  }

  const spinServeState = {
    ...base,
    phase: 'countdown' as const,
    countdown: 6,
    servingToward: 'left' as const,
    variant: freshVariant({ spin: true, scoring: 'classic' }),
  };
  const rightBot = pongBot(config, 'right', 'hard');
  expect(rightBot(spinServeState, tickContext(1))).toEqual({
    kind: 'serve',
    point: 0,
  });
});
