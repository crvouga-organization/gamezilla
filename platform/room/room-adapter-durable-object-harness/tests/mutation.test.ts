import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('the tests notice every way to lose a move, or to keep a room that is over', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set(campaign.mutants.map(({ id }) => id))
  );
}, 120_000);
