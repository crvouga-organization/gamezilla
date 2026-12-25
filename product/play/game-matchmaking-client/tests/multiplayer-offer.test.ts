import { expect, test } from 'bun:test';
import { multiplayerOfferStatus } from '@libs/game-matchmaking-client-ts/multiplayer-offer';

const TWO_SEAT = {
  white_id: 'alice',
  black_id: 'bob',
  red_id: null,
  blue_id: null,
};

const FOUR_SEAT = {
  white_id: 'alice',
  black_id: 'bob',
  red_id: 'carol',
  blue_id: 'dan',
};

test('multiplayerOfferStatus tracks two-seat offers, own offered state, answers and watchers', () => {
  const two = (open: boolean, actorId: string, offerBy: string) =>
    multiplayerOfferStatus({ game: TWO_SEAT, open, actorId, offerBy });
  expect(two(false, 'alice', 'bob')).toEqual({
    state: 'none',
    agreed: 0,
    total: 2,
  });
  expect(two(true, 'watcher', 'bob')).toEqual({
    state: 'none',
    agreed: 0,
    total: 2,
  });
  expect(two(true, 'alice', '')).toEqual({
    state: 'offer',
    agreed: 0,
    total: 2,
  });
  expect(two(true, 'alice', 'alice')).toEqual({
    state: 'offered',
    agreed: 1,
    total: 2,
  });
  expect(two(true, 'bob', 'alice')).toEqual({
    state: 'answer',
    agreed: 1,
    total: 2,
  });
});

test('multiplayerOfferStatus tracks four-seat votes so accepted players see offered', () => {
  const votes = JSON.stringify(['alice', 'bob']);
  const four = (actorId: string) =>
    multiplayerOfferStatus({
      game: FOUR_SEAT,
      open: true,
      actorId,
      offerBy: 'alice',
      votes,
    });
  expect(four('alice')).toEqual({ state: 'offered', agreed: 2, total: 4 });
  expect(four('bob')).toEqual({ state: 'offered', agreed: 2, total: 4 });
  expect(four('carol')).toEqual({ state: 'answer', agreed: 2, total: 4 });
  expect(four('dan')).toEqual({ state: 'answer', agreed: 2, total: 4 });
});
