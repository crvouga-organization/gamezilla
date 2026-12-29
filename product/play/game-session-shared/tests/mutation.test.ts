import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('the tests of finished matches notice every way to bring one back', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set(campaign.mutants.map(({ id }) => id))
  );
}, 60_000);
