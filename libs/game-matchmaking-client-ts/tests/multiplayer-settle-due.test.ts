import { expect, test } from 'bun:test';
import { multiplayerSettleDue } from '@libs/game-matchmaking-client-ts/multiplayer-settle-due';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';

function liveGame(outcome: MultiplayerGame['outcome']): MultiplayerGame {
  return {
    id: 'live-match',
    white_id: 'cedar',
    black_id: 'bob',
    fen: 'counting-race:0',
    pgn: '',
    revision: 0,
    turn: '',
    outcome,
    reason: outcome === 'ongoing' ? null : 'target score',
    time_control: null,
    white_ms: null,
    black_ms: null,
    clock_at_ms: null,
    paused_at_ms: null,
    draw_offer_by: null,
    rematch_offer_by: null,
    rematch_of: null,
    white_rating: null,
    black_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    setup_ready: null,
  };
}

test('a live result the durable game lacks is settled now, not at the next sweep', () => {
  // regression: live-match-result-waits-for-sweep
  const now = 1_717_200_000_000;
  expect(
    multiplayerSettleDue(liveGame('white'), liveGame('ongoing'), now)
  ).toBe('live-match');
  expect(
    multiplayerSettleDue(liveGame('white'), liveGame('white'), now)
  ).toBeNull();
  expect(
    multiplayerSettleDue(liveGame('ongoing'), liveGame('ongoing'), now)
  ).toBeNull();
  expect(
    multiplayerSettleDue(
      liveGame('white'),
      { ...liveGame('ongoing'), id: 'another-match' },
      now
    )
  ).toBeNull();
  expect(multiplayerSettleDue(null, liveGame('ongoing'), now)).toBeNull();
  expect(
    multiplayerSettleDue(
      { ...liveGame('white'), turn: 'bob' },
      { ...liveGame('ongoing'), turn: 'bob' },
      now
    )
  ).toBe('live-match');
});

test('a game from before turns had a time asks the server to start one', () => {
  const now = 1_717_200_000_000;
  const cards = { ...liveGame('ongoing'), turn: 'bob' };
  expect(multiplayerSettleDue(cards, cards, now)).toBeNull();
  expect(multiplayerSettleDue(cards, cards, now, true)).toBe('live-match');
  const timed = {
    ...cards,
    turn_due_ms: now + 1_000,
    turn_due_revision: cards.revision,
  };
  expect(multiplayerSettleDue(timed, timed, now, true)).toBeNull();
  expect(multiplayerSettleDue(timed, timed, now + 1_000, true)).toBe(
    'live-match'
  );
  const paused = { ...cards, paused_at_ms: now };
  expect(multiplayerSettleDue(paused, paused, now, true)).toBeNull();
});
