import { expect, test } from 'bun:test';
import {
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import sql from '@platform/sql-shared/sql';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { OPPONENT_TIME_CONTROL_KEY } from '@product/game-matchmaking-search-shared/search-config';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  agreedStakes,
  askedStakes,
  OPPONENT_STAKES_KEY,
  type PlayStakes,
  stakesOf,
} from '@product/game-matchmaking-shared/match-choice';
import { acceptGameMatch } from '@product/game-matchmaking-shared/match-handoff';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { rateFinishedGame } from '@product/game-matchmaking-shared/rate-finished-game';
import { MultiplayerRatingRepository } from '@product/game-matchmaking-shared/rating-repository';
import { openConformanceDb } from '@product/permissions-shared/world';
import { countingRules } from './counting-rules';
import { seedMultiplayerGame } from './seed-multiplayer-game';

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
  { asked: [], agreed: 'casual' },
  { asked: ['casual', 'casual'], agreed: 'casual' },
  { asked: ['rated', 'rated', 'rated', 'rated'], agreed: 'rated' },
] as const)('a game for $asked is $agreed', ({ asked, agreed }) => {
  expect(agreedStakes(asked)).toBe(agreed);
});

test('the searches decide what a new game is played for', async () => {
  expect(await pairedFor(['rated', 'rated'])).toBe('rated');
  await expect(pairedFor(['rated', 'casual'])).rejects.toThrow('same stakes');
  expect(() => agreedStakes(['rated', 'rated', 'rated', 'casual'])).toThrow(
    'same stakes'
  );
  expect(await pairedFor(['casual', 'casual'])).toBe('casual');
});

test('only an explicit rated choice can put a rating at stake', async () => {
  expect(await pairedFor([undefined, undefined])).toBe('casual');
  await expect(pairedFor([undefined, 'rated'])).rejects.toThrow('same stakes');
  expect(await pairedFor([undefined, 'casual'])).toBe('casual');
  expect(stakesOf(null)).toBe('casual');
  expect(stakesOf(undefined)).toBe('casual');
  expect(stakesOf({})).toBe('casual');
  expect(stakesOf({ stakes: null })).toBe('casual');
  expect(stakesOf({ stakes: '' })).toBe('casual');
  expect(stakesOf({ stakes: 'RATED' })).toBe('casual');
  expect(stakesOf({ stakes: 'CASUAL' })).toBe('casual');
  expect(stakesOf({ stakes: 'unexpected' })).toBe('casual');
  expect(stakesOf({ stakes: 'rated' })).toBe('rated');
  expect(askedStakes(undefined)).toBe('casual');
  expect(askedStakes(null)).toBe('casual');
  expect(askedStakes(1)).toBe('casual');
  expect(askedStakes(true)).toBe('casual');
  expect(askedStakes({})).toBe('casual');
  expect(askedStakes(['rated'])).toBe('casual');
  expect(askedStakes('RATED')).toBe('casual');
  expect(askedStakes('rated')).toBe('rated');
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
    const rated = await rateFinishedGame(
      db,
      { ...FINISHED, stakes: 'rated' },
      NOW_MS
    );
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

test.each([
  { stored: 'rated', claimed: 'casual' },
  { stored: 'casual', claimed: 'rated' },
  { stored: null, claimed: 'rated' },
  { stored: 'RATED', claimed: 'rated' },
])(
  'RT-11: a losing player claiming $claimed cannot change a $stored settlement',
  async ({ stored, claimed }) => {
    const db = await openGames();
    try {
      const before: MultiplayerGame = {
        ...FINISHED,
        outcome: 'ongoing',
        reason: null,
        turn: 'bob',
        stakes: stored,
      };
      await seedMultiplayerGame(db, before);
      const repo = new MultiplayerGameRepository(db);
      await db.transaction((tx) =>
        new MultiplayerGameRepository(tx).save(
          before,
          {
            ...before,
            stakes: claimed,
            revision: before.revision + 1,
            outcome: 'white',
            reason: 'resignation',
          },
          NOW_MS,
          { server: true }
        )
      );
      const saved = await repo.byId(before.id);
      expect(saved).toMatchObject({ outcome: 'white', stakes: stored });
      const ratings = new MultiplayerRatingRepository(db);
      const loser = await ratings.read('bob', 'counting:blitz');
      const winner = await ratings.read('alice', 'counting:blitz');
      if (stored === 'rated') {
        expect(loser.rating).toBeLessThan(1500);
        expect(winner.rating).toBeGreaterThan(1500);
        expect(saved?.black_rating_diff).toBeLessThan(0);
      } else {
        for (const person of [loser, winner])
          expect(person).toMatchObject({ rating: 1500, games: 0 });
        expect(saved).toMatchObject({
          white_rating_diff: null,
          black_rating_diff: null,
        });
      }
    } finally {
      await db.disconnect();
    }
  }
);
