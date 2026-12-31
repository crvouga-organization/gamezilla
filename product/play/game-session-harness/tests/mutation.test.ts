import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('live room controls, restart safety, delivery budgets and finished matches detect scripted regressions', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'accept-previous-epoch-controls',
      'accept-spectator-controls',
      'reuse-epoch-on-authority-restart',
      'double-requested-snapshots',
      'double-snapshot-fanout',
      'a-late-command-begins-the-room-of-a-finished-match',
      'nobody-looks-again-after-starting-a-room',
      'a-room-brought-up-to-date-repeats-its-refusal',
      'an-emptied-room-refuses-the-command',
      'a-room-goes-on-after-the-end-of-its-match',
      'another-end-is-taken-for-the-saved-one',
      'early-visitor-departure-recorded-away',
    ])
  );
}, 60_000);
