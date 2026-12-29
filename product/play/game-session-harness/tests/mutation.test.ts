import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { sessionCampaign } from './scripted-mutants';

test('live room controls, restart safety, delivery budgets and finished matches detect scripted regressions', () => {
  expect(verifyMutations(sessionCampaign)).toEqual(
    new Set([
      'accept-previous-epoch-controls',
      'accept-spectator-controls',
      'reuse-epoch-on-authority-restart',
      'double-requested-snapshots',
      'double-snapshot-fanout',
      'a-late-command-begins-the-room-of-a-finished-match',
      'nobody-looks-again-after-starting-a-room',
      'an-emptied-room-refuses-the-command',
      'a-room-goes-on-after-the-end-of-its-match',
      'another-end-is-taken-for-the-saved-one',
      'players-who-came-early-are-forgotten',
    ])
  );
}, 60_000);
