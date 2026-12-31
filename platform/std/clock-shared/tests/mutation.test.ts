import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { clockCampaign } from './scripted-mutants';

test('the tests of the beat of a display detect every scripted mutation', () => {
  expect(verifyMutations(clockCampaign)).toEqual(
    new Set([
      'believe-every-told-refresh-time',
      'let-the-beat-jump',
      'take-a-left-out-refresh-for-a-slower-display',
    ])
  );
}, 30_000);
