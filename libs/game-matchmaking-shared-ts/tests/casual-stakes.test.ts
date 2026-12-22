import { expect, test } from 'bun:test';
import { OPPONENT_TIME_CONTROL_KEY } from '@libs/game-matchmaking-search-shared-ts/search-config';
import { findOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-opponent-mutation';
import { type MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  agreedStakes,
  OPPONENT_STAKES_KEY,
  type PlayStakes,
  stakesOf,
} from '@libs/game-matchmaking-shared-ts/match-choice';
import { acceptGameMatch } from '@libs/game-matchmaking-shared-ts/match-handoff';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { rateFinishedGame } from '@libs/game-matchmaking-shared-ts/rate-finished-game';
import { MultiplayerRatingRepository } from '@libs/game-matchmaking-shared-ts/rating-repository';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import {
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { parseStandardSchema } from '@pkgs/sync-engine-shared-ts/standard-schema';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { countingRules } from './counting-rules';

const NOW_MS = Date.parse('2026-12-22T00:00:00.000Z');

const GAMES = createTurnGames([
  {
    rules: countingRules('counting'),
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counting/',
        notice: {
          side: (side) => side,
          ending: () => undefined,
          timeoutDraw: () => 'Out of time.',
        },
      },
      history: { record: () => '' },
    },
  },
]);

async function openGames() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  await reconcileOutbox(db);
  return db;
}

async function pairedFor(asked: readonly (PlayStakes | undefined)[]) {
  const db = await openGames();
  try {
    let ids = 0;
    await acceptGameMatch(
      db,
      {
        matchId: 'pair',
        participants: asked.map((stakes, index) => ({
          id: `search-${String(index)}`,
          ownerId: `person-${String(index)}`,
          joinedAtMs: NOW_MS,
          data: {
            [OPPONENT_TIME_CONTROL_KEY]: 'counting/5+0',
            ...(stakes === undefined ? {} : { [OPPONENT_STAKES_KEY]: stakes }),
          },
          metadata: null,
        })),
      },
      {
        nowMs: NOW_MS,
        createId: () => `id-${String(++ids)}`,
        tieBreak: () => true,
      },
      GAMES
    );
    const [game] = await db.query(
      sql<{ stakes: string }>`SELECT stakes FROM chess_multiplayer_games`
    );
    return game?.stakes;
  } finally {
    await db.disconnect();
  }
}

test.each([
  { asked: ['rated', 'rated'], agreed: 'rated' },
  { asked: ['rated', 'casual'], agreed: 'casual' },
  { asked: ['casual', 'casual'], agreed: 'casual' },
  { asked: ['rated', 'rated', 'rated', 'casual'], agreed: 'casual' },
] as const)('a game for $asked is $agreed', ({ asked, agreed }) => {
  expect(agreedStakes(asked)).toBe(agreed);
});

test('the searches decide what a new game is played for', async () => {
  expect(await pairedFor(['rated', 'rated'])).toBe('rated');
  expect(await pairedFor(['rated', 'casual'])).toBe('casual');
  expect(await pairedFor(['casual', 'casual'])).toBe('casual');
});

test('apps from before the choice still get the rated games they expect', async () => {
  expect(await pairedFor([undefined, undefined])).toBe('rated');
  expect(await pairedFor([undefined, 'casual'])).toBe('casual');
  expect(stakesOf({})).toBe('rated');
  expect(stakesOf({ stakes: null })).toBe('rated');
});

test('a device can ask for a casual or a rated game and nothing else', async () => {
  const ask = async (stakes: unknown) =>
    (
      await parseStandardSchema(findOpponentMutation.args, {
        spaceId: 'space',
        requestId: 'request',
        timeControl: 'counting/5+0',
        stakes,
      })
    ).ok;
  expect(await ask('casual')).toBe(true);
  expect(await ask('rated')).toBe(true);
  expect(await ask(undefined)).toBe(true);
  expect(await ask('double')).toBe(false);
});

type CountRow = Record<string, unknown>;

const FINISHED: MultiplayerGame = {
  id: 'game',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'counting:2',
  pgn: '',
  revision: 2,
  turn: '',
  outcome: 'white',
  reason: 'resignation',
  time_control: 'counting/5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: null,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  rematch_of: null,
  white_rating: '1500?',
  black_rating: '1500?',
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

test('a casual result changes no rating and is counted for each person', async () => {
  const db = await openGames();
  try {
    const pool = 'counting:blitz';
    const ratings = new MultiplayerRatingRepository(db);
    const before = {
      rating: 1640,
      ratingDeviation: 80,
      volatilityMicros: 60_000,
      games: 12,
    };
    await ratings.write('alice', pool, before, NOW_MS);
    for (const _game of ['first', 'second'])
      expect(
        await rateFinishedGame(db, { ...FINISHED, stakes: 'casual' }, NOW_MS)
      ).toMatchObject({ white_rating_diff: null, black_rating_diff: null });
    expect(await ratings.read('alice', pool)).toEqual(before);
    expect(
      await db.query(sql<CountRow>`SELECT owner_id, rating, games, casual_games
        FROM chess_multiplayer_ratings ORDER BY owner_id`)
    ).toEqual([
      { owner_id: 'alice', rating: 1640, games: 12, casual_games: 2 },
      { owner_id: 'bob', rating: 1500, games: 0, casual_games: 2 },
    ]);
    const rated = await rateFinishedGame(db, FINISHED, NOW_MS);
    expect(rated.white_rating_diff).toBeGreaterThan(0);
    expect(
      await db.query(sql<CountRow>`SELECT owner_id, games, casual_games
        FROM chess_multiplayer_ratings ORDER BY owner_id`)
    ).toEqual([
      { owner_id: 'alice', games: 13, casual_games: 2 },
      { owner_id: 'bob', games: 1, casual_games: 2 },
    ]);
  } finally {
    await db.disconnect();
  }
});
