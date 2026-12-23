import { expect, test } from 'bun:test';
import { dispatchViewBlur } from '@platform/chess-board-harness/chess-board';

// regression: board-blur-event-realm
test('switching away can blur the worker window', () => {
  expect(() => dispatchViewBlur(window)).not.toThrow();
});
