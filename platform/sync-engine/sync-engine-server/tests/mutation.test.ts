import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('the tests of forgotten receipts notice every way to save a change twice', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set(campaign.mutants.map(({ id }) => id))
  );
}, 120_000);
