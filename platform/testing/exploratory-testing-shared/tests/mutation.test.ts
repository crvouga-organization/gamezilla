import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('exploration detects weakened bounds, vacuous checks and changed failure identity', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'allow-zero-budget.batches',
      'allow-zero-budget.scenariosPerBatch',
      'allow-zero-target.maxSteps',
      'credit-unchecked-property',
      'accept-unrelated-failure',
    ])
  );
}, 30_000);
