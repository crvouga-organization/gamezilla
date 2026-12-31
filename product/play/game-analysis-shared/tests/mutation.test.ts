import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { agreementCampaign } from './scripted-mutants';

test('engine agreement rejects every scripted mutation', () => {
  expect(verifyMutations(agreementCampaign)).toEqual(
    new Set(['judge-forced-moves', 'judge-one-match', 'ignore-the-rating'])
  );
}, 30_000);
