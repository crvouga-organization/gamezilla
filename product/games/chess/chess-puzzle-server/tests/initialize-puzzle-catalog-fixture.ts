import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createLogger } from '@platform/logger-shared/logger';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import { InitializePuzzleCatalog } from '@product/chess-puzzle-server/initialize-puzzle-catalog';
import { CHESS_PUZZLES_LOAD_FILE_RELATIVE } from '@product/chess-puzzle-server/load-file-constants';
import { puzzleCatalogueTopic } from '@product/game-puzzle-shared/puzzle-catalogue';
import { GAME_PUZZLE_SUB } from '@product/game-puzzle-shared/sub';

async function exportEmptyCatalog(): Promise<Uint8Array> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...GAME_PUZZLE_SUB.tables, syncEngineTopicSeq])
    );
    return await db.exportDatabaseBytes();
  } finally {
    await db.disconnect();
  }
}

const emptyCatalog: Promise<Uint8Array> = exportEmptyCatalog();

export async function openCatalog(csv: string) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await db.importDatabaseBytes(await emptyCatalog);
  const store = new ObjectStoreImplInMemory();
  await writeUtf8(store, CHESS_PUZZLES_LOAD_FILE_RELATIVE, csv);
  const clock = { now: () => 1_700_000_000_000 };
  const logger = createLogger({
    name: 'test',
    level: 'silent',
    now: clock.now,
  });
  const pubsub = createInMemoryPubSub({ logger });
  const pushes: unknown[] = [];
  pubsub.subscribe(puzzleCatalogueTopic(), (push) => pushes.push(push));
  const initialize = new InitializePuzzleCatalog(db, {
    loadFileStore: store,
    clock,
    logger,
    pubsub,
  });
  return {
    db,
    store,
    initialize,
    pushes,
    close: async () => {
      pubsub.close();
      await db.disconnect();
    },
  };
}
const HEADER =
  'PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags';
const FEN = '6k1/5p1p/1p4p1/p1bN1p2/2Pq1P2/1P5P/1P1Q2P1/7K w - - 1 32';

export function csv(id: string, rating: number): string {
  return `${HEADER}\n${id},${FEN},d2c3 d4g1,${rating},112,100,43,mate mateIn1,,`;
}
