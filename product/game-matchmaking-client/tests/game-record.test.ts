import { describe, expect, test } from 'bun:test';
import { gameRecord } from '@product/game-matchmaking-client/game-record';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import type {
  GameRecordMetadata,
  GameRules,
  RegisteredTurnGame,
} from '@platform/turn-game-shared/game-rules';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';

const asked: {
  position: string;
  history: string;
  metadata: GameRecordMetadata;
}[] = [];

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

const FOUR_SEATS: GameRules = {
  ...rules,
  id: 'stub-four',
  sides: ['white', 'black', 'red', 'blue'],
  recognizes: (position) => position.startsWith('stub-four:'),
  initial: () => 'stub-four:start',
};

const recorded = (game: GameRules, namespace: string): RegisteredTurnGame => ({
  rules: game,
  capabilities: {
    matchmaking: {
      clockChoices: true as const,
      namespace,
      notice: {
        timeoutDraw: () => '',
        side: () => '',
        ending: () => undefined,
      },
    },
    history: {
      record: (position, history, metadata) => {
        asked.push({ position, history, metadata });
        return 'the record';
      },
    },
  },
});

const GAMES = createTurnGames([
  recorded(rules, 'stub/'),
  recorded(FOUR_SEATS, 'stub-four/'),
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

const NAMES = { white: 'alice', black: 'bob' };

describe("a matched game's record", () => {
  test.each(['ongoing', 'aborted'] as const)(
    'an %s game has none, and the game is never asked',
    (outcome) => {
      asked.length = 0;
      expect(gameRecord(stored({ outcome }), NAMES, GAMES)).toBeNull();
      expect(asked).toEqual([]);
    }
  );

  test('a finished game asks the game once, with both people, the result and the clock choice', () => {
    asked.length = 0;
    expect(
      gameRecord(stored({ outcome: 'draw', reason: 'agreement' }), NAMES, GAMES)
    ).toBe('the record');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      position: 'stub:after',
      history: 'stub history',
      metadata: {
        participants: [
          { name: 'alice', rating: '1500?' },
          { name: 'bob', rating: null },
        ],
        outcome: 'draw',
        reason: 'agreement',
        timeControl: { minutes: 5, incrementSeconds: 0, daysPerMove: 0 },
      },
    });
  });

  test.each([
    ['stub/2+1', { minutes: 2, incrementSeconds: 1, daysPerMove: 0 }],
    ['stub/3d', { minutes: 3 * 24 * 60, incrementSeconds: 0, daysPerMove: 3 }],
    [null, null],
  ] as const)(
    'the clock choice %s is described to the game as %o',
    (control, described) => {
      asked.length = 0;
      gameRecord(stored({ time_control: control }), NAMES, GAMES);
      if (described === null) expect(asked[0]?.metadata.timeControl).toBeNull();
      else expect(asked[0]?.metadata.timeControl).toMatchObject(described);
    }
  );

  test('a game for four names every person in the order they sit', () => {
    asked.length = 0;
    gameRecord(
      stored({ fen: 'stub-four:after' }),
      { white: 'Alice', black: 'Bob', red: 'Carol', blue: 'Dave' },
      GAMES
    );
    expect(
      asked[0]?.metadata.participants.map((person) => person.name)
    ).toEqual(['Alice', 'Bob', 'Carol', 'Dave']);
  });
});
