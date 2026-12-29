import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('the tests of a space room notice every needless or missing entry', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set(campaign.mutants.map(({ id }) => id))
  );
}, 60_000);
