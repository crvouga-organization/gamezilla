import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('engine agreement rejects every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set(['judge-forced-moves', 'judge-one-match', 'ignore-the-rating'])
  );
}, 30_000);
