import { expect, test } from 'bun:test';
import {
  paddlePlan,
  reachedTarget,
  sharedInstruction,
} from '../src/paddle-court/policy';

test('shared directions cover both paddles with the available controls', () => {
  expect(sharedInstruction('shared', 'wide')).toBe(
    'Each player moves their own paddle: W and S the left, the arrow keys the right.'
  );
  expect(sharedInstruction('shared', 'compact')).toBe(
    'Each player drags their own paddle up and down.'
  );
  expect(sharedInstruction('independent', 'wide')).toBeNull();

  expect(sharedInstruction('independent', 'compact')).toBeNull();
});
test('the score and touch prompt have independent display conditions', () => {
  for (const mode of ['wide', 'compact'] as const)
    for (const portrait of [true, false])
      for (const countdown of [true, false]) {
        const plan = paddlePlan(mode, portrait, countdown);
        expect(plan).toEqual(
          mode === 'wide'
            ? { hint: false, scoreline: false }
            : { hint: countdown, scoreline: portrait }
        );
      }
});
test('widens how far a drag moves the paddle about the middle, and stays on the court', () => {
  expect(reachedTarget(0.2, 'normal')).toBe(0.2);
  expect(reachedTarget(0.5, 'high')).toBe(0.5);
  expect(reachedTarget(0.75, 'high')).toBeCloseTo(0.825);
  expect(reachedTarget(0.75, 'highest')).toBeCloseTo(0.9);
  expect(reachedTarget(0.95, 'highest')).toBe(1);
  expect(reachedTarget(0.05, 'highest')).toBe(0);
});
