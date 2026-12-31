import { expect, test } from 'bun:test';
import {
  createTurnGames,
  type GameRules,
  type GameWinner,
} from '@platform/turn-game-shared/game-rules';
import { playMultiplayerMove } from '@product/game-matchmaking-shared/game';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  matchDrawn,
  matchedResult,
  matchWinners,
} from '@product/game-matchmaking-shared/match-winners';
import { multiplayerNotices } from '@product/game-matchmaking-shared/multiplayer-notices';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  boardOf,
  finishedMatchOf,
  matchResultFor,
} from '@product/game-matchmaking-shared/profile-match-standings';
import { rateFinishedGame } from '@product/game-matchmaking-shared/rate-finished-game';
import { openConformanceDb } from '@product/permissions-shared/world';
import { MULTISEAT_RULES, multiseatGame } from './multiseat-fixture';
import { seedMultiplayerGame } from './seed-multiplayer-game';

test('a matched result cannot award a win to a missing seat', () => {
  const sides = ['white', 'black'] as const;
  expect(() => matchedResult('blue', sides)).toThrow('only seats');
  expect(matchedResult('white', sides)).toEqual({
    outcome: 'white',
    winners: null,
  });
});

function endsWith(winner: GameWinner): MultiplayerGame {
  const rules: GameRules = {
    ...MULTISEAT_RULES,
    play: () => ({
      position: 'four-seat-reference:5',
      history: '5',
      label: 'Step',
      turn: 'black',
      winner,
      reason: 'level on points',
    }),
  };
  const games = createTurnGames([
    {
      rules,
      capabilities: {
        matchmaking: {
          clockChoices: true,
          namespace: 'four-seat-reference/',
          notice: { side: String, ending: String, timeoutDraw: String },
        },
        history: { record: () => '' },
      },
    },
  ]);
  return playMultiplayerMove(
    multiseatGame({ fen: 'four-seat-reference:4', revision: 4 }),
    { actorId: 'alice', revision: 4, uci: 'step', nowMs: 0 },
    games
  ).game;
}

// regression: rated-shared-win-saved-as-draw
test('a rated game some players tie for first is won by those players only', () => {
  const game = endsWith(['red', 'black']);
  expect(matchWinners(game)).toEqual(['black', 'red']);
  expect(matchDrawn(game)).toBe(false);
  const results = (['alice', 'bob', 'carol', 'dave'] as const).map((person) =>
    matchResultFor(game, person)
  );
  expect(results).toEqual(['lost', 'won', 'won', 'lost']);
  expect(
    boardOf([finishedMatchOf(game)]).entries.map((entry) => [
      entry.person,
      entry.wins,
    ])
  ).toEqual([
    ['bob', 1],
    ['carol', 1],
    ['alice', 0],
    ['dave', 0],
  ]);
});

test('an app from before shared wins still reads the ending as a draw', () => {
  expect(endsWith(['red', 'black']).outcome).toBe('draw');
});

test('everyone tied is a draw and one player ahead wins alone', () => {
  const level = endsWith(['white', 'black', 'red', 'blue']);
  expect(matchDrawn(level)).toBe(true);
  expect(matchWinners(level)).toEqual([]);
  const alone = endsWith(['blue']);
  expect(alone.outcome).toBe('blue');
  expect(alone.winners).toBeNull();
  expect(matchWinners(alone)).toEqual(['blue']);
});

test('sharing the win raises both winners alike and lowers both others alike', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    const rated = await rateFinishedGame(
      db,
      { ...endsWith(['black', 'red']), stakes: 'rated' },
      1_000
    );
    expect(rated.black_rating_diff).toBeGreaterThan(0);
    expect(rated.red_rating_diff).toBe(rated.black_rating_diff);
    expect(rated.white_rating_diff).toBeLessThan(0);
    expect(rated.blue_rating_diff).toBe(rated.white_rating_diff);
  } finally {
    await db.disconnect();
  }
});

test('the saved row keeps who shared the win', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    const before = multiseatGame({ fen: 'four-seat-reference:4', revision: 4 });
    await seedMultiplayerGame(db, before);
    const repository = new MultiplayerGameRepository(db);
    await repository.save(before, endsWith(['black', 'red']), 1_000, {
      server: false,
    });
    const stored = await repository.byId(before.id);
    expect(stored && matchWinners(stored)).toEqual(['black', 'red']);
  } finally {
    await db.disconnect();
  }
});

test('each notice names a winner to those who lost and a loser to those who won', () => {
  const notices = multiplayerNotices({
    ...endsWith(['black', 'red']),
    time_control: 'four-seat-reference/3d',
  });
  expect(
    notices.map(({ userId, opponentId, result }) => [
      userId,
      result,
      opponentId,
    ])
  ).toEqual([
    ['alice', 'lost', 'bob'],
    ['bob', 'won', 'alice'],
    ['carol', 'won', 'alice'],
    ['dave', 'lost', 'bob'],
  ]);
});
