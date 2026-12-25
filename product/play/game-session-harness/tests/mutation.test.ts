import { expect, test } from 'bun:test';
import { verifyMutations } from '@pkgs/property-shared-ts/mutation-runner';
import { sessionCampaign } from './scripted-mutants';

test('live room controls, restart safety and delivery budgets detect scripted regressions', () => {
  expect(verifyMutations(sessionCampaign)).toEqual(
    new Set([
      'accept-previous-epoch-controls',
      'accept-spectator-controls',
      'reuse-epoch-on-authority-restart',
      'double-requested-snapshots',
      'double-snapshot-fanout',
    ])
  );
}, 60_000);
