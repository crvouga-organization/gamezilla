import { describe, expect, test } from 'bun:test';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { settleMultiplayerClock } from '@product/game-matchmaking-shared/multiplayer-clock';

const rules: GameRules = {
  id: 'stub',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:start',
  play: () => null,
  replay: () => 'stub:start',
  legal: () => [],
  canWin: (position, side) => !position.includes(`bare-${side}`),
  moves: () => [],
};

const GAMES = createTurnGames([
  {
    rules,
    capabilities: {
      matchmaking: {
        clockChoices: true as const,
        namespace: 'stub/',
        notice: {
          timeoutDraw: () => '',
          side: () => '',
          ending: () => undefined,
        },
      },
      history: { record: () => '' },
    },
  },
]);

function stored(patch: Partial<MultiplayerGame> = {}): MultiplayerGame {
  return {
    id: 'game-1',
    white_id: 'white-user',
    black_id: 'black-user',
    fen: 'stub:after',
    pgn: 'stub history',
    revision: 2,
    turn: 'white-user',
    outcome: 'white',
    reason: 'resignation',
    time_control: 'stub/5+0',
    white_ms: 1_000,
    black_ms: 30_000,
    clock_at_ms: 0,
    paused_at_ms: null,
    draw_offer_by: null,
    rematch_offer_by: null,
    rematch_of: null,
    white_rating: '1500?',
    black_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    setup_ready: null,
    ...patch,
  };
}

describe('a flag fall', () => {
  const due = (fen: string) =>
    stored({ fen, outcome: 'ongoing', reason: null, time_control: 'stub/1+0' });

  test('loses for the side to move when the other side can still win', () => {
    expect(
      settleMultiplayerClock(due('stub:middlegame'), 1_000, GAMES)
    ).toMatchObject({
      outcome: 'black',
      reason: 'timeout',
      white_ms: 0,
    });
  });

  test('draws when the other side cannot win by the game rules', () => {
    expect(
      settleMultiplayerClock(due('stub:bare-black'), 1_000, GAMES)
    ).toMatchObject({
      outcome: 'draw',
      reason: 'timeout vs insufficient material',
      white_ms: 0,
    });
  });

  test('changes nothing while time is left', () => {
    const game = due('stub:bare-black');
    expect(settleMultiplayerClock(game, 999, GAMES)).toBe(game);
  });
});
