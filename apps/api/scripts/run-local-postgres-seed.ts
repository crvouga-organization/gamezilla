// @io-wall-ok process

import { ChessPuzzleLoadFileSeeder } from '@product/chess-puzzle-server/chess-puzzle-load-file-seeder';
import { chessPackageRootFromLoadFileModule } from '@product/chess-puzzle-server/load-file';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { wallClock } from '@platform/clock-shared/wall';
import { ComposedDatabaseSeeder } from '@platform/db-seed-shared/composed-database-seeder';
import type { DatabaseSeeder } from '@platform/db-seed-shared/database-seeder';
import { createLogger } from '@platform/logger-shared/logger';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { LOCAL_DATABASE_URL } from '@platform/postgres-local-shared/ports';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import { PlatformPackSeeder } from './platform-pack-seeder';

const fs = wallNodeFs();

export function localChessPuzzleLoadFileRoot(): string {
  return chessPackageRootFromLoadFileModule();
}

export function localSeeders(): readonly DatabaseSeeder[] {
  return [
    new ChessPuzzleLoadFileSeeder({
      loadFileStore: createNodeFsObjectStore({
        rootDir: localChessPuzzleLoadFileRoot(),
        fs,
        layout: 'tree',
      }),
      now: wallClock.now,
    }),
    new PlatformPackSeeder(wallClock),
  ];
}

export async function runLocalSeed(
  databaseUrl: string = LOCAL_DATABASE_URL
): Promise<void> {
  process.stdout.write(`[postgres] seed start ${databaseUrl}\n`);
  const logger = createLogger({ name: 'postgres:seed', now: wallClock.now });
  const { pool, sqlClient } = createPgPool({
    connectionString: databaseUrl,
    dbScope: appPostgresDbScope(),
    max: 1,
  });
  try {
    const databaseSeeder = new ComposedDatabaseSeeder();
    for (const seeder of localSeeders()) databaseSeeder.register(seeder);
    await databaseSeeder.seed({ sqlClient, logger });
  } finally {
    await pool.end();
  }
  process.stdout.write('[postgres] seed complete\n');
}

if (import.meta.main) {
  await runLocalSeed();
}
