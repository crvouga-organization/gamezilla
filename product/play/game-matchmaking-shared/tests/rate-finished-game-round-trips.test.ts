import { expect, test } from 'bun:test';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { NEW_MULTIPLAYER_RATING } from '@product/game-matchmaking-shared/multiplayer-rating';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { rateFinishedGame } from '@product/game-matchmaking-shared/rate-finished-game';
import {
  lockOwnersAndRatingsForUpdate,
  MultiplayerRatingRepository,
} from '@product/game-matchmaking-shared/rating-repository';
import { openConformanceDb } from '@product/permissions-shared/world';

const FINISHED: MultiplayerGame = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'stub:0',
  pgn: '',
  revision: 3,
  turn: '',
  outcome: 'white',
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: 0,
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

test('rating a finished game reads and writes both players in single canonically ordered statements', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    let inFlight = 0;
    let waves = 0;
    const readSql: string[] = [];
    const writeSql: {
      readonly wave: number;
      readonly values: readonly unknown[];
    }[] = [];
    const track = async <T>(
      text: string,
      values: readonly unknown[],
      work: () => Promise<T>
    ) => {
      if (inFlight === 0) waves += 1;
      if (text.includes('FROM chess_multiplayer_ratings')) readSql.push(text);
      if (text.includes('INSERT INTO chess_multiplayer_ratings'))
        writeSql.push({ wave: waves, values });
      inFlight += 1;
      await Promise.resolve();
      await Promise.resolve();
      try {
        return await work();
      } finally {
        inFlight -= 1;
      }
    };
    const tx: SqlTx = {
      query: (q) => track(q.sql, q.values, () => db.query(q)),
      run: (q) => track(q.sql, q.values, () => db.run(q)),
    };

    const reversed: MultiplayerGame = {
      ...FINISHED,
      white_id: 'zoe',
      black_id: 'amy',
      stakes: 'rated',
    };
    const rated = await rateFinishedGame(tx, reversed, 1_000);

    expect(readSql).toHaveLength(1);
    expect(writeSql).toHaveLength(1);
    const writtenValues = writeSql[0]?.values ?? [];
    expect(writtenValues.indexOf('amy')).toBeLessThan(
      writtenValues.indexOf('zoe')
    );
    expect(rated.white_rating_diff).toBeGreaterThan(0);
    expect(rated.black_rating_diff).toBeLessThan(0);
    const stored = await db.query(
      sql<{
        owner_id: string;
      }>`SELECT owner_id FROM chess_multiplayer_ratings ORDER BY owner_id`
    );
    expect(stored.map((row) => row.owner_id)).toEqual(['amy', 'zoe']);
  } finally {
    await db.disconnect();
  }
});

test('rating repository single write and empty writeMany behave consistently', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    const repo = new MultiplayerRatingRepository(db);
    await repo.writeMany([], 1_000);
    await repo.write(
      'solo',
      'blitz',
      { ...NEW_MULTIPLAYER_RATING, rating: 1550, games: 1 },
      2_000
    );
    const read = await repo.read('solo', 'blitz');
    expect(read.rating).toBe(1550);
    expect(read.games).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('rating a finished casual game writes all players in a single canonically ordered statement', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    const writeSql: { readonly values: readonly unknown[] }[] = [];
    const tx: SqlTx = {
      query: (q) => db.query(q),
      run: (q) => {
        if (q.sql.includes('INSERT INTO chess_multiplayer_ratings')) {
          writeSql.push({ values: q.values });
        }
        return db.run(q);
      },
    };
    const casual: MultiplayerGame = {
      ...FINISHED,
      white_id: 'zoe',
      black_id: 'amy',
      stakes: 'casual',
    };
    await rateFinishedGame(tx, casual, 2_000);

    expect(writeSql).toHaveLength(1);
    const writtenValues = writeSql[0]?.values ?? [];
    expect(writtenValues.indexOf('amy')).toBeLessThan(
      writtenValues.indexOf('zoe')
    );
    const stored = await db.query(
      sql<{
        owner_id: string;
        casual_games: number | null;
      }>`SELECT owner_id, casual_games FROM chess_multiplayer_ratings ORDER BY owner_id`
    );
    expect(stored).toEqual([
      { owner_id: 'amy', casual_games: 1 },
      { owner_id: 'zoe', casual_games: 1 },
    ]);
  } finally {
    await db.disconnect();
  }
});

test('rating repository single countCasual and empty countCasualMany behave consistently', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    const repo = new MultiplayerRatingRepository(db);
    await repo.countCasualMany([], 'blitz', 1_000);
    await repo.countCasual('solo', 'blitz', 2_000);
    await repo.countCasualMany(['solo', 'solo'], 'blitz', 3_000);
    const stored = await db.query(
      sql<{
        owner_id: string;
        casual_games: number | null;
      }>`SELECT owner_id, casual_games FROM chess_multiplayer_ratings ORDER BY owner_id`
    );
    expect(stored).toEqual([{ owner_id: 'solo', casual_games: 2 }]);
  } finally {
    await db.disconnect();
  }
});

test('prelockedRatings skips reading ratings again in rateFinishedGame', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
  ]);
  try {
    const readSql: string[] = [];
    const tx: SqlTx = {
      query: (q) => {
        if (q.sql.includes('FROM chess_multiplayer_ratings'))
          readSql.push(q.sql);
        return db.query(q);
      },
      run: (q) => db.run(q),
    };
    const { ratings } = await lockOwnersAndRatingsForUpdate(
      db,
      ['alice', 'bob'],
      'blitz',
      1_000
    );
    const rated = await rateFinishedGame(
      tx,
      { ...FINISHED, stakes: 'rated' },
      2_000,
      { prelockedRatings: ratings }
    );
    expect(readSql).toHaveLength(0);
    expect(rated.white_rating_diff).toBeGreaterThan(0);
    expect(rated.black_rating_diff).toBeLessThan(0);
  } finally {
    await db.disconnect();
  }
});
