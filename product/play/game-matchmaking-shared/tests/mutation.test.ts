import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('multiplayer clock and rating properties kill every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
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
      'note-an-unchanged-match-again',
      'name-people-of-an-unknown-match',
      'publish-an-offer-instead-of-the-end',
      'refuse-a-wish-that-came-true',
      'take-any-end-for-the-wished-one',
      'confirm-a-move-the-game-went-on-without',
      'confirm-an-offer-after-the-end',
      'pass-on-the-refusal-of-a-room-without-the-end',
      'claim-before-the-wait-is-over',
      'claim-against-a-player-who-is-here',
      'win-by-claim-without-the-means-to-win',
      'give-the-whole-wait-back-each-time',
      'count-the-wait-while-nobody-waited',
      'charge-a-pause-to-the-player-away',
      'send-any-number-of-reports',
      'report-a-match-without-a-result',
      'measure-casual-matches',
    ])
  );
}, 30_000);
