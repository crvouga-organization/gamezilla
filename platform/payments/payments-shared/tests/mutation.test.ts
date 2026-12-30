import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('subscription entitlement rejects every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'invert-priority',
      'early-expiry',
      'extend-grace',
      'ignore-confirmation',
    ])
  );
}, 30000);
