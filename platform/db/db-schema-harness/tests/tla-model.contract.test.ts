import { describe, test } from 'bun:test';
import { expectPass, expectViolation, TEST_TIMEOUT_MS } from './model-checks';

describe('reconciliation protocol (TLA+, exhaustive within the stated bounds)', () => {
  test(
    'Safe: every invariant and action property holds',
    () => expectPass('safe', 1_000_000),
    TEST_TIMEOUT_MS
  );

  test(
    'Liveness: reconcile converges under fairness despite crashes and lock waits',
    () => expectPass('liveness', 100_000),
    TEST_TIMEOUT_MS
  );

  test(
    'UnlockedRead: safety does not depend on the advisory lock',
    () => expectPass('unlocked-read', 100_000),
    TEST_TIMEOUT_MS
  );

  test(
    'mutant: a destructive repair by an older build breaks monotonic schemas',
    () => expectViolation('mutation-destructive', 'ColsMonotone'),
    TEST_TIMEOUT_MS
  );

  test(
    'mutant: deploying before the schema is reconciled breaks deployed-version support',
    () => expectViolation('mutation-unguarded-deploy', 'AllDeployedSupported'),
    TEST_TIMEOUT_MS
  );

  test(
    'mutant: without a lock timeout a waiting schema change stalls application writes without bound',
    () => expectViolation('mutation-no-lock-timeout', 'AppStallBounded'),
    TEST_TIMEOUT_MS
  );
});
