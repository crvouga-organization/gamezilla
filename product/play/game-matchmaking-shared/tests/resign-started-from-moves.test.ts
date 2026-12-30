import { expect, test } from 'bun:test';
import { resignGame } from '../src/game-decisions';
import type { MultiplayerGame } from '../src/game-state';

const game: MultiplayerGame = {
  id: 'match-1',
  white_id: 'white-person',
  black_id: 'black-person',
  outcome: 'ongoing',
  reason: '',
  turn: 'white',
  revision: 4,
  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  pgn: '*',
  paused_at_ms: null,
  setup_ready: null,
  draw_offer_by: '',
  draw_votes: null,
  rematch_offer_by: '',
  rematch_votes: null,
  rematch_of: null,
  time_control: null,
  white_ms: null,
  black_ms: null,
  clock_at_ms: null,
  white_rating: null,
  black_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
};

test('resign is allowed once both sides have moved even if a caller says play has not begun', () => {
  const result = resignGame(game, 'white-person', false);
  expect(result.outcome).toBe('black');
  expect(result.reason).toBe('resignation');
});
