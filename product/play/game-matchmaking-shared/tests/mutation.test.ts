import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { matchmakingCampaign } from './scripted-mutants';

test('multiplayer clock and rating properties kill every scripted mutation', () => {
  expect(verifyMutations(matchmakingCampaign)).toEqual(
    new Set([
      'allow-move-at-deadline',
      'credit-negative-elapsed-time',
      'rewind-next-turn',
      'charge-during-pause',
      'refund-played-time-on-resume',
      'grant-double-increment',
      'carry-over-daily-balance',
      'reuse-player-deviation-for-opponent',
      'rate-first-opponent-only',
      'count-opponents-as-games',
      'freeze-volatility',
      'record-shared-victory-as-draw',
      'read-only-first-winner',
      'rate-winners-as-beating-each-other',
      'credit-only-sole-winner',
    ])
  );
}, 30_000);
