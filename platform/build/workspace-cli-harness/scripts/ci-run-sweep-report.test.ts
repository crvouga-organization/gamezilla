import { expect, test } from 'bun:test';

import { ranAndFailed } from './ci-run-sweep-report';

test('a missed report tracks a cancelled job only if it ran', () => {
  const job = {
    id: 1,
    name: 'Promote release with Durable Object migration',
    url: 'https://github.com/o/r/actions/runs/4242/job/1',
  };
  expect(ranAndFailed({ ...job, conclusion: 'cancelled', steps: 0 })).toBe(
    false
  );
  expect(ranAndFailed({ ...job, conclusion: 'cancelled', steps: 3 })).toBe(
    true
  );
  expect(
    ranAndFailed({ ...job, conclusion: 'startup_failure', steps: 0 })
  ).toBe(true);
  expect(ranAndFailed({ ...job, conclusion: 'skipped', steps: 0 })).toBe(false);
});
