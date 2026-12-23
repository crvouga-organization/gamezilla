import { fileURLToPath } from 'node:url';
import { InitializePuzzleCatalog } from '@product/chess-puzzle-server/initialize-puzzle-catalog';
import { chessPackageRootFromLoadFileModule } from '@product/chess-puzzle-server/load-file';
import { resolveToolingDatabaseUrl } from '@product/chess-puzzle-server/tooling-database-url';
import { appPostgresDbScope } from '@product/db-shared/scope';
import { refreshSecretsIntoEnv } from '@product/secrets-server/secrets';
import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createLogger } from '@platform/logger-shared/logger';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { createRepoTreeObjectStore } from '@platform/object-store-node-fs-server/repo-tree-store';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const logger = createLogger({ name: 'puzzle-catalog', now: wallClock.now });
await refreshSecretsIntoEnv();
const { databaseUrl } = await resolveToolingDatabaseUrl({
  configStore: createRepoTreeObjectStore({ rootDir: repoRoot }),
  http: createGlobalHttpClient(),
  repoRoot,
  surface: 'chess:initialize-catalog',
});
const { pool, sqlClient } = createPgPool({
  connectionString: databaseUrl,
  dbScope: appPostgresDbScope(),
  max: 1,
});
try {
  const summary = await new InitializePuzzleCatalog(sqlClient, {
    loadFileStore: createNodeFsObjectStore({
      rootDir: chessPackageRootFromLoadFileModule(),
      fs: wallNodeFs(),
      layout: 'tree',
    }),
    clock: wallClock,
    connectionRetryTimers: wallTimers,
    logger,
    pubsub: null,
  }).run();
  logger.info(
    summary === null ? 'existing catalog preserved' : 'puzzles loaded',
    summary ?? {}
  );
} finally {
  await pool.end();
}
