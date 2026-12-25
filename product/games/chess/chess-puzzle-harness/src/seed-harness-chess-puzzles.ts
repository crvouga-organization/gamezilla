import { join } from 'node:path';
import { createLogger } from '@platform/logger-shared/logger';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { ChessPuzzleLoadFileSeeder } from '@product/chess-puzzle-server/chess-puzzle-load-file-seeder';

const LOAD_FILE_KEY = 'chess-puzzles.harness.csv';

export const HARNESS_CHESS_FEED_POOL_KEY = 'chess-puzzles-pool.harness.csv';

const HARNESS_CHESS_SEED_NOW_MS = 1_700_000_000_000;

export async function seedHarnessChessPuzzles(args: {
  readonly sqlClient: SqlClient;
  readonly loadFileKey?: string;
}): Promise<void> {
  const fixturesDir = join(import.meta.dirname, '../fixtures');
  const loadFileKey = args.loadFileKey ?? LOAD_FILE_KEY;
  const seeder = new ChessPuzzleLoadFileSeeder({
    loadFileStore: createNodeFsObjectStore({
      rootDir: fixturesDir,
      fs: wallNodeFs(),
      layout: 'tree',
    }),
    loadFileKey,
    now: () => HARNESS_CHESS_SEED_NOW_MS,
  });
  await seeder.seed({
    sqlClient: args.sqlClient,
    logger: createLogger({
      name: 'harness:seed-chess-puzzles',
      level: 'silent',
      now: () => HARNESS_CHESS_SEED_NOW_MS,
    }),
  });
}
