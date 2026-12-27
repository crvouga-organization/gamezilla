import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('exploration detects weakened bounds, vacuous checks and changed failure identity', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'credit-settlement-send',
      'skip-delivery-probe',
      'skip-retry-interruption',
      'credit-missing-deadline',
      'credit-unchecked-recovery',
      'credit-another-phase',
      'ignore-post-fault-timers',
      'skip-exact-deadline',
      'spend-budget-on-early-races',
      'postpone-paired-races',
      'discard-reordered-histories',
      'lose-prefix-decisions',
      'inherit-settlement-decisions',
      'replay-unrelated-tail',
      'ignore-late-fault-sites',
      'allow-zero-probe-steps',
      'forget-the-recorded-execution',
      'isolate-faults-from-races',
      'credit-race-without-injection',
      'credit-skipped-operation',
      'deliver-all-copies-at-once',
      'allow-zero-budget.batches',
      'allow-zero-budget.scenariosPerBatch',
      'allow-zero-target.maxSteps',
      'credit-unchecked-property',
      'credit-fault-without-sweep',
      'credit-fault-without-work',
      'accept-unrelated-failure',
    ])
  );
}, 30_000);
