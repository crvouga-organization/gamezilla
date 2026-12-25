import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { simulationCampaign } from './scripted-mutants';

test('authority input invariants detect every scripted mutation', () => {
  expect(verifyMutations(simulationCampaign)).toEqual(
    new Set([
      'invert-sequence-priority',
      'accept-already-committed-sequence',
      'alias-incoming-packet',
      'admit-input-after-tick-commits',
      'admit-one-extra-future-tick',
      'overfill-command-queue',
      'retain-superseded-input',
    ])
  );
}, 30_000);
