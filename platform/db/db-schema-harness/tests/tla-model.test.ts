import { describe, test } from 'bun:test';
import { expectViolation, TEST_TIMEOUT_MS } from './model-checks';

describe('reconciliation protocol (TLA+, one counterexample)', () => {
  test(
    'mutant: a destructive repair by an older build breaks monotonic schemas',
    () => expectViolation('mutation-destructive', 'ColsMonotone'),
    TEST_TIMEOUT_MS
  );
});
