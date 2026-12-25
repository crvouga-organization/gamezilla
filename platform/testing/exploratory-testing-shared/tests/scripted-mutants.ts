import {
  type Mutant,
  runMutations,
} from '@platform/property-shared/mutation-runner';

const file =
  'platform/testing/exploratory-testing-shared/src/bounded-exploration.ts';
const test = 'tests/determinism.property.test.ts';
const mutants: readonly Mutant[] = [
  ...['budget.batches', 'budget.scenariosPerBatch', 'target.maxSteps'].map(
    (field) => ({
      file,
      test,
      id: `allow-zero-${field}`,
      find: `assert.positiveInteger(\n    ${field},`,
      replace: `assert.nonNegativeInteger(\n    ${field},`,
      evidence: /\(fail\) bounded exploration rejects 0 batches/,
    })
  ),
  {
    file,
    test,
    id: 'credit-unchecked-property',
    find: 'if ((tally.checks[id] ?? 0) === 0)',
    replace: 'if ((tally.checks[id] ?? 0) < 0)',
    evidence: /\(fail\) a blocked action cannot earn credit/,
  },
  {
    file: 'platform/testing/exploratory-testing-shared/src/minimize.ts',
    test,
    id: 'accept-unrelated-failure',
    find: 'if (outcome.failure?.fingerprint !== search.fingerprint)',
    replace: 'if (outcome.failure === null)',
    evidence: /\(fail\) minimization cannot substitute a different exception/,
  },
];

export const campaign = { entry: import.meta, mutants };
runMutations(campaign);

export const poolId = 'exploratory-testing-shared-ts';
