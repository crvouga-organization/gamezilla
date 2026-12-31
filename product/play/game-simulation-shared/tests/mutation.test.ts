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
      'hurry-after-the-playhead',
      'take-a-late-picture-for-another-display',
      'follow-every-wobble-of-the-playhead',
      'plan-a-picture-back-in-time',
      'wait-for-a-clock-that-was-set-back',
      'leave-the-planned-picture-as-it-was',
      'lose-a-position-nobody-took',
      'wait-for-a-late-worker',
      'believe-every-told-refresh-time',
      'let-the-beat-jump',
      'take-a-left-out-refresh-for-a-slower-display',
    ])
  );
}, 30_000);
