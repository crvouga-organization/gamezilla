import { expect, test } from 'bun:test';
import { verifyMutations } from '@pkgs/property-shared-ts/mutation-runner';
import { campaign } from './scripted-mutants';

test('return navigation and pending lifetime reject every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'future-marker',
      'off-by-one-expiry',
      'escape-local-route',
      'loop-back-to-callback',
    ])
  );
}, 30000);
