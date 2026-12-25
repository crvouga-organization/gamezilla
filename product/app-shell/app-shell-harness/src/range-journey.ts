import {
  changeWait,
  setupRatings,
  waitingRatings,
} from '@product/game-matchmaking-harness/local-range';
import type { LocalFixtureStack } from '@product/test-world-harness/stack-fixtures';

export function rangeFixture(stack: LocalFixtureStack) {
  const wide = { points: 200, requestId: 'wide-first' };
  const narrow = { points: 5, requestId: 'narrow-second' };
  return {
    prepare: (a: string, b: string) => setupRatings(stack, [a, b]),
    waiting: () => waitingRatings(stack),
    async narrow() {
      const [alice] = await waitingRatings(stack);
      if (!alice || Number(alice.primary_rating) !== 1000)
        throw Error('Waiting for the 1000-rated player');
      for (const change of [wide, narrow, wide]) {
        if (!(await changeWait(stack, alice, change)))
          throw Error('The active wait rejected ' + change.requestId);
      }
      return async () =>
        changeWait(stack, alice, { points: 200, requestId: 'wide-latest' });
    },
  };
}
