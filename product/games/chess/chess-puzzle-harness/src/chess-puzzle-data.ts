import { ChessPuzzleLoadFileSeeder } from '@product/chess-puzzle-server/chess-puzzle-load-file-seeder';
import { GAME_PUZZLE_SUB } from '@product/game-puzzle-shared/sub';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorLocalSql } from '@product/test-world-harness/identity';
import { writeServerFixture } from '@product/test-world-harness/write-server-fixture';
import { createLogger } from '@platform/logger-shared/logger';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

const INGEST_KEY = 'ingest.csv';

export type StoredPuzzleRow = {
  readonly id: string;
  readonly fen: string;
  readonly moves: string;
  readonly rating: number;
  readonly rating_deviation: number;
  readonly popularity: number;
  readonly nb_plays: number;
  readonly themes: unknown;
  readonly game_url: string | null;
  readonly opening_tags: unknown;
};

export const ingestChessPuzzleCsv = scenarioAction({
  name: 'ingestChessPuzzleCsv',
  act: async (s, csv: string) => {
    const store = new ObjectStoreImplInMemory();
    await writeUtf8(store, INGEST_KEY, csv, 'text/csv');
    const now = () => s.harness.clock.now();
    const seeder = new ChessPuzzleLoadFileSeeder({
      loadFileStore: store,
      loadFileKey: INGEST_KEY,
      now,
    });
    await writeServerFixture(s, GAME_PUZZLE_SUB.topicMap, (sqlClient) =>
      seeder.seed({
        sqlClient,
        logger: createLogger({ name: 'harness:ingest', level: 'silent', now }),
      })
    );
  },
});

function selectPuzzles(db: Pick<SqlTx, 'query'>): Promise<StoredPuzzleRow[]> {
  return db.query(sql<StoredPuzzleRow>`
    SELECT id, fen, moves, rating, rating_deviation, popularity, nb_plays,
      themes, game_url, opening_tags
    FROM chess_puzzles
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `);
}

export function readServerPuzzles(
  s: ProductHarness
): Promise<StoredPuzzleRow[]> {
  return selectPuzzles(s.harness.serverSql.sqlClient);
}

export const editChessPuzzleRating = scenarioAction({
  name: 'editChessPuzzleRating',
  act: async (s, puzzleId: string, rating: number) => {
    await writeServerFixture(s, GAME_PUZZLE_SUB.topicMap, async (db) => {
      await db.run(sql`
      UPDATE chess_puzzles
      SET rating = ${rating}
      WHERE id = ${puzzleId}
      `);
    });
  },
});

export type LocalPuzzleRow = {
  readonly fen: string;
  readonly moves: string;
  readonly deleted: boolean;
};

export async function readLocalPuzzleRow(
  s: ProductHarness,
  actorId: string,
  puzzleId: string
): Promise<LocalPuzzleRow | null> {
  const db = actorLocalSql(s, actorId);
  if (db === null) return null;
  const rows = await db.query(sql<{
    readonly fen: string;
    readonly moves: string;
    readonly deleted_at: string | null;
  }>`
    SELECT fen, moves, deleted_at
    FROM chess_puzzles
    WHERE id = ${puzzleId}
    LIMIT 1
  `);
  const row = rows[0];
  if (row === undefined) return null;
  return {
    fen: row.fen,
    moves: row.moves,
    deleted: row.deleted_at !== null,
  };
}
