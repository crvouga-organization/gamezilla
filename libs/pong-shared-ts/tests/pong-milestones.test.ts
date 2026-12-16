import { expect, test } from 'bun:test';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import {
  pongGameShared,
  pongPositionCodec,
} from '@libs/pong-shared-ts/pong-game';
import {
  initialPongState,
  type PongState,
} from '@libs/pong-shared-ts/pong-state';
import { createPongStep } from '@libs/pong-shared-ts/pong-step';

const config = pongConfig();
const step = createPongStep(config);

function scoreGoalForLeft(startState: PongState): {
  readonly before: PongState;
  readonly after: PongState;
} {
  let current = startState;
  for (let tick = 1; tick <= 300; tick += 1) {
    const context = {
      tick,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: ((tick - 1) * 1000) / config.tickRate,
      random: () => 0.9,
    };
    const next = step(
      current,
      [
        {
          playerId: 'left',
          sequence: tick,
          tick,
          value: { kind: 'target', target: 0 },
        },
        {
          playerId: 'right',
          sequence: tick,
          tick,
          value: { kind: 'target', target: 0 },
        },
      ],
      context
    );
    if (next.score.left > current.score.left) {
      return { before: current, after: next };
    }
    current = next;
  }
  throw new Error('Expected left to score within 300 ticks');
}

test('pongGameShared records milestones whenever a rally score changes including final point', () => {
  const codec = pongPositionCodec;
  const milestone = pongGameShared.registration.simulation?.milestone;
  expect(milestone).toBeDefined();
  if (milestone === undefined) return;

  const base = initialPongState(config, () => 0.9);
  const firstRally = scoreGoalForLeft({
    ...base,
    targetScore: 2,
    countdown: 1,
    servingToward: 'right',
  });
  expect(firstRally.after.score).toEqual({ left: 1, right: 0 });
  expect(firstRally.after.phase).toBe('countdown');

  const secondRally = scoreGoalForLeft({
    ...firstRally.after,
    countdown: 1,
    servingToward: 'right',
  });
  expect(secondRally.after.phase).toBe('completed');
  expect(secondRally.after.winner).toBe('left');
  expect(secondRally.after.score).toEqual({ left: 2, right: 0 });

  const initialEncoded = codec.encode({ ...base, targetScore: 2 });
  const beforeGoalEncoded = codec.encode(firstRally.before);
  const firstPointEncoded = codec.encode(firstRally.after);
  const finalPointEncoded = codec.encode(secondRally.after);

  expect(milestone(initialEncoded, beforeGoalEncoded)).toBeNull();
  expect(milestone(beforeGoalEncoded, firstPointEncoded)).toEqual({
    label: '1–0',
  });
  expect(milestone(firstPointEncoded, finalPointEncoded)).toEqual({
    label: '2–0',
  });
});
