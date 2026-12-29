import { expect, test } from 'bun:test';
import { dailyPuzzleLimitApplicationLayer } from '@product/permissions-harness/application';

import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';

test('the configured rated puzzle quota reads starts at the daily boundary', async () => {
  // regression: puzzle-quota-start-count-binding
  const decision = dailyPuzzleLimitApplicationLayer(
    buildPermissionPolicy({
      usageLimits: { ratedPuzzles: { guest: 20, free: null, paid: null } },
    })
  );
  const context = {
    decisionId: 'daily-puzzle-limit',
    caseId: 'literal-boundary',
    world: undefined,
  };
  const earlier = {
    'who is asking': 'guest',
    'rated puzzles started today': 0,
    'rated puzzles started before today': 100,
  };
  expect(await decision.decide(earlier, context)).toEqual({
    answer: 'yes',
    reason: 'none',
  });
  expect(
    await decision.decide(
      { ...earlier, 'rated puzzles started today': 20 },
      context
    )
  ).toEqual({ answer: 'no', reason: 'daily puzzle limit reached' });
});
