import { expect, test } from 'bun:test';
import { pongConfig } from '@libs/pong-shared-ts/pong-config';
import { createPongSettle } from '@libs/pong-shared-ts/pong-settle';
import { initialPongState } from '@libs/pong-shared-ts/pong-state';

const config = pongConfig();
const settle = createPongSettle(config);
const corrected = initialPongState(config, () => 0);
const edge = config.paddleHeight / 2;

function paddleAt(y: number) {
  return {
    ...corrected,
    paddles: {
      ...corrected.paddles,
      left: { ...corrected.paddles.left, y },
    },
  };
}

test('a visible paddle correction eases in', () => {
  const state = paddleAt(edge);
  const shown = settle(state, paddleAt(edge + 100), state, 0.5);
  expect(shown.paddles.left.y).toBe(edge + 50);
});

test('a correction too small to see lands at once, so a paddle reaches the edge', () => {
  const state = paddleAt(edge);
  const shown = settle(state, paddleAt(edge + 0.25), state, 1);
  expect(shown.paddles.left.y).toBe(edge);
});
