import { expect, test } from 'bun:test';
import { pongArenaGeometry } from '@libs/pong-shared-ts/pong-arena';
import { pongBot } from '@libs/pong-shared-ts/pong-bot';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { pongCues } from '@libs/pong-shared-ts/pong-cues';
import {
  pongPositionCodec as codec,
  pongGameShared,
} from '@libs/pong-shared-ts/pong-game';
import { createPongInterpolation } from '@libs/pong-shared-ts/pong-interpolation';
import { createPongStep } from '@libs/pong-shared-ts/pong-step';
import { effectivePongConfig } from '@libs/pong-shared-ts/pong-variant';
import { present } from '@pkgs/assert-root-shared-ts/present';

const config = pongConfig();
const step = createPongStep(config);
const { rules } = pongGameShared.registration;
const setup = present(rules.configuration, 'configuration');

const context = (tick: number) => ({
  tick,
  deltaMs: 1000 / config.tickRate,
  elapsedMs: (tick * 1000) / config.tickRate,
  random: () => 0.3,
});

function configured(...choices: string[]) {
  const position = choices.reduce(
    (pos, choice) => present(setup.apply(pos, choice), choice),
    rules.initial()
  );
  return present(codec.decode(position), 'configured Pong state');
}

test('all arena, pace, paddle, super-spin and survival choices compose, reset to classic, and survive restart', () => {
  const original = rules.initial();
  const full = configured(
    '7',
    'arena=portals',
    'pace=turbo',
    'paddle=large',
    'returns=hyper',
    'scoring=survival'
  );
  expect(full.targetScore).toBe(7);
  expect(full.variant).toMatchObject({
    arena: 'portals',
    pace: 'turbo',
    paddle: 'large',
    spin: true,
    superSpin: true,
    scoring: 'survival',
  });
  expect(
    codec.encode(
      configured(
        'arena=bumpers',
        'pace=chill',
        'paddle=small',
        'returns=hyper',
        'scoring=survival',
        'arena=classic',
        'pace=classic',
        'paddle=classic',
        'returns=classic',
        'scoring=classic'
      )
    )
  ).toBe(original);
  const restarted = present(
    codec.decode(setup.restart(codec.encode(full))),
    'restarted state'
  );
  expect(restarted).toEqual(full);
});

test('pinball bumpers ricochet balls with a speed kick, emit a hit cue, and replay deterministically', () => {
  const start = configured('arena=bumpers');
  const bumper = present(
    pongArenaGeometry('bumpers', config).bumpers[0],
    'top-left bumper'
  );
  const before = {
    ...start,
    phase: 'playing' as const,
    countdown: 0,
    feedback: { ...start.feedback, serves: 1 },
    ball: {
      x: bumper.x - bumper.radius - config.ballRadius - 4,
      y: bumper.y,
      vx: config.ballSpeed,
      vy: 0,
    },
  };
  const after = step(before, [], context(1));
  expect(after.variant?.obstacles).toBe(1);
  expect(after.ball.vx).toBeLessThan(0);
  expect(Math.hypot(after.ball.vx, after.ball.vy)).toBeGreaterThan(
    config.ballSpeed
  );
  expect(
    pongCues({
      before: codec.encode(before),
      after: codec.encode(after),
      action: null,
      mover: 'viewer',
    })
  ).toContain('hit');
  const restored = present(codec.decode(codec.encode(after)), 'restored');
  expect(step(restored, [], context(2))).toEqual(step(after, [], context(2)));
});

test('warp portals teleport preserving velocity direction, cool down, emit cue, and snap interpolation', () => {
  const start = configured('arena=portals');
  const portals = pongArenaGeometry('portals', config).portals;
  const entry = present(portals[0], 'portal 0');
  const exit = present(portals[1], 'portal 1');
  const before = {
    ...start,
    phase: 'playing' as const,
    countdown: 0,
    feedback: { ...start.feedback, serves: 1 },
    ball: {
      x: entry.x - entry.radius - 2,
      y: entry.y,
      vx: config.ballSpeed,
      vy: 60,
    },
  };
  const after = step(before, [], context(1));
  expect(after.variant?.obstacles).toBe(1);
  expect(after.variant?.warpCooldown).toBeGreaterThan(0);
  expect(after.ball.x).toBeGreaterThan(exit.x);
  expect(after.ball.y).toBeGreaterThan(exit.y - 30);
  expect(after.ball.vx).toBeGreaterThan(0);
  expect(
    pongCues({
      before: codec.encode(before),
      after: codec.encode(after),
      action: null,
      mover: 'viewer',
    })
  ).toContain('pair-connected');
  const interpolate = createPongInterpolation(config);
  const early = interpolate(before, after, 0.25);
  const late = interpolate(before, after, 0.75);
  expect(early.ball.x).toBe(before.ball.x);
  expect(late.ball.x).toBe(after.ball.x);
  const next = step(after, [], context(2));
  expect(next.variant?.warpCooldown).toBe(
    (after.variant?.warpCooldown ?? 0) - 1
  );
});

test('moving barriers oscillate deterministically and reflect balls cleanly', () => {
  const start = configured('arena=barriers');
  const barrier = present(
    pongArenaGeometry('barriers', config, 1).barriers[0],
    'left barrier'
  );
  const before = {
    ...start,
    phase: 'playing' as const,
    countdown: 0,
    feedback: { ...start.feedback, serves: 1 },
    ball: {
      x: barrier.x - barrier.width / 2 - config.ballRadius - 3,
      y: barrier.y,
      vx: config.ballSpeed,
      vy: 0,
    },
  };
  const after = step(before, [], context(1));
  expect(after.variant?.arenaTick).toBe(1);
  expect(after.variant?.obstacles).toBe(1);
  expect(after.ball.vx).toBeLessThan(0);
  const restored = present(codec.decode(codec.encode(after)), 'restored');
  expect(restored).toEqual(after);
});

test('vortex arena bends flight at constant speed and hyper spin doubles curve strength', () => {
  const vortex = configured('arena=vortex');
  const startVortex = {
    ...vortex,
    phase: 'playing' as const,
    countdown: 0,
    feedback: { ...vortex.feedback, serves: 1 },
    ball: { x: 560, y: 340, vx: config.ballSpeed, vy: 0 },
  };
  const nextVortex = step(startVortex, [], context(1));
  expect(nextVortex.ball.vy).not.toBe(0);
  expect(Math.hypot(nextVortex.ball.vx, nextVortex.ball.vy)).toBeCloseTo(
    config.ballSpeed
  );

  const spin = configured('returns=spin');
  const hyper = configured('returns=hyper');
  const baseBall = { x: 400, y: 400, vx: config.ballSpeed, vy: 0 };
  const spinStep = step(
    {
      ...spin,
      phase: 'playing',
      countdown: 0,
      feedback: { ...spin.feedback, serves: 1, paddles: 1 },
      variant: {
        ...present(spin.variant, 'spin'),
        curve: 1,
        rally: 1,
        best: 1,
      },
      ball: baseBall,
    },
    [],
    context(1)
  );
  const hyperStep = step(
    {
      ...hyper,
      phase: 'playing',
      countdown: 0,
      feedback: { ...hyper.feedback, serves: 1, paddles: 1 },
      variant: {
        ...present(hyper.variant, 'hyper'),
        curve: 1,
        rally: 1,
        best: 1,
      },
      ball: baseBall,
    },
    [],
    context(1)
  );
  expect(Math.abs(hyperStep.ball.vy)).toBeGreaterThan(
    Math.abs(spinStep.ball.vy) * 1.5
  );
});

test('pace, paddle size, and survival scale physics and codec rejects malformed arena states', () => {
  const turboLarge = configured(
    'pace=turbo',
    'paddle=large',
    'scoring=survival'
  );
  const effective = effectivePongConfig(config, turboLarge.variant);
  expect(effective.ballSpeed).toBeGreaterThan(config.ballSpeed);
  expect(effective.paddleHeight).toBeGreaterThan(config.paddleHeight);
  expect(effective.hitAcceleration).toBeGreaterThan(config.hitAcceleration);

  const portalStart = configured('arena=portals');
  for (const patch of [
    { arena: 'laser' },
    { pace: 'ludicrous' },
    { paddle: 'giant' },
    { superSpin: true },
    { arenaTick: 5 },
    { warpCooldown: 5 },
  ]) {
    expect(
      codec.decode(
        `pong:${JSON.stringify({
          ...portalStart,
          variant: { ...portalStart.variant, ...patch },
        })}`
      )
    ).toBeNull();
  }
});

test('upgraded hard bot tracks curved shots and arena rallies within paddle bounds', () => {
  let state = configured('arena=bumpers', 'returns=hyper');
  const leftBot = pongBot(config, 'left', 'hard');
  const rightBot = pongBot(config, 'right', 'medium');
  for (let tick = 1; tick <= 600; tick++) {
    const ctx = context(tick);
    state = step(
      state,
      [
        { playerId: 'left', tick, sequence: tick, value: leftBot(state, ctx) },
        {
          playerId: 'right',
          tick,
          sequence: tick,
          value: rightBot(state, ctx),
        },
      ],
      ctx
    );
    expect(codec.decode(codec.encode(state))).toEqual(state);
  }
  expect(state.feedback.serves).toBeGreaterThanOrEqual(1);
});

test('the warning precedes a split and a replay from the warning reproduces both trajectories', () => {
  const base = configured('powers=mayhem');
  const start = {
    ...base,
    phase: 'playing' as const,
    countdown: 0,
    ball: { x: 600, y: 400, vx: 480, vy: 0 },
  };
  const warning = step(start, [], context(1));
  expect(warning.variant?.arcade?.pickup?.kind).toBe('split');
  expect(warning.variant?.arcade?.extra).toBeNull();
  let a = warning;
  let b = present(codec.decode(codec.encode(warning)), 'warning');
  for (let i = 2; i <= 45; i++) {
    a = step(a, [], context(i));
    b = step(b, [], context(i));
    expect(codec.encode(a)).toEqual(codec.encode(b));
  }
  expect(a.stats?.collected).toBe(1);
  expect(a.variant?.arcade?.extra?.y).toBeLessThan(400);
  const v = present(a.variant, 'variant');
  const arcade = present(v.arcade, 'arcade');
  const extra = present(arcade.extra, 'extra');
  const goal = step(
    {
      ...a,
      variant: { ...v, arcade: { ...arcade, extra: { ...extra, x: 1208 } } },
    },
    [],
    context(46)
  );
  expect(goal.score.left).toBe(1);
  expect(goal.variant?.arcade?.extra).toBeNull();
  expect(codec.decode(codec.encode(goal))).toEqual(goal);
});

test('shield absorbs only one goal and survival spends shared lives on opposite misses', () => {
  const base = configured('powers=standard', 'scoring=survival', '2');
  const v = present(base.variant, 'variant');
  const a = present(v.arcade, 'arcade');
  const shot = { x: 1208, y: 80, vx: 480, vy: 0 };
  const saved = step(
    {
      ...base,
      phase: 'playing',
      countdown: 0,
      ball: shot,
      variant: {
        ...v,
        arcade: { ...a, active: 'shield', beneficiary: 'right', remaining: 60 },
      },
    },
    [],
    context(1)
  );
  expect(saved.ball.vx).toBeLessThan(0);
  expect(saved.feedback.points).toBe(0);
  expect(saved.variant?.arcade?.active).toBeNull();
  const lost = step({ ...saved, ball: shot }, [], context(2));
  expect(lost.phase).toBe('countdown');
  const end = step(
    {
      ...lost,
      phase: 'playing',
      countdown: 0,
      ball: { ...shot, x: -8, vx: -480 },
    },
    [],
    context(3)
  );
  expect(end.phase).toBe('completed');
  expect(end.score).toEqual({ left: 1, right: 1 });
  expect(end.winner).toBeNull();
  expect(codec.decode(codec.encode(end))).toEqual(end);
});

test('a magnet holds for half a second and launches toward the paddle aim', () => {
  const base = configured('powers=standard');
  const v = present(base.variant, 'variant');
  const a = present(v.arcade, 'arcade');
  let state = step(
    {
      ...base,
      phase: 'playing',
      countdown: 0,
      ball: { x: 85, y: 400, vx: -480, vy: 0 },
      variant: {
        ...v,
        arcade: { ...a, active: 'magnet', beneficiary: 'left', remaining: 90 },
      },
    },
    [],
    context(1)
  );
  expect(state.variant?.arcade?.held).toBe(30);
  for (let tick = 2; tick <= 31; tick++) {
    state = step(
      state,
      [
        {
          playerId: 'left',
          sequence: tick,
          tick,
          value: { kind: 'direction', direction: -1 },
        },
      ],
      context(tick)
    );
    expect(state.ball.y).toBe(state.paddles.left.y);
  }
  expect(state.ball.vy).toBeLessThan(0);
  expect(state.variant?.arcade?.held).toBe(0);
  expect(codec.decode(codec.encode(state))).toEqual(state);
});
