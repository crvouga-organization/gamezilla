import { fileURLToPath } from 'node:url';
import { runInitializePuzzleCatalog } from '@libs/chess-puzzle-server-ts/initialize-puzzle-catalog';
import { chessPackageRootFromLoadFileModule } from '@libs/chess-puzzle-server-ts/load-file';
import { resolveToolingDatabaseUrl } from '@libs/chess-puzzle-server-ts/tooling-database-url';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { refreshSecretsIntoEnv } from '@libs/secrets-server-ts/secrets';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createLogger } from '@pkgs/logger-shared-ts/logger';
import { createNodeFsObjectStore } from '@pkgs/object-store-node-fs-server-ts/impl-node-fs';
import { createRepoTreeObjectStore } from '@pkgs/object-store-node-fs-server-ts/repo-tree-store';
import { wallNodeFs } from '@pkgs/object-store-node-fs-server-ts/wall-node-fs';
import { createPgPool } from '@pkgs/sql-client-postgres-server-ts/connect';

const CATALOG_CONNECT_TIMEOUT_MS = 10_000;
const CATALOG_QUERY_TIMEOUT_MS = 30_000;

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const logger = createLogger({ name: 'puzzle-catalog', now: wallClock.now });
await refreshSecretsIntoEnv();
const { databaseUrl } = await resolveToolingDatabaseUrl({
  configStore: createRepoTreeObjectStore({ rootDir: repoRoot }),
  http: createGlobalHttpClient(),
  repoRoot,
  surface: 'chess:initialize-catalog',
});
const summary = await runInitializePuzzleCatalog({
  openSession: () => {
    const { pool, sqlClient } = createPgPool({
      connectionString: databaseUrl,
      dbScope: appPostgresDbScope(),
      max: 1,
      connectionTimeoutMillis: CATALOG_CONNECT_TIMEOUT_MS,
      query_timeout: CATALOG_QUERY_TIMEOUT_MS,
    });
    return {
      sqlClient,
      close: () => pool.end(),
    };
  },
  loadFileStore: createNodeFsObjectStore({
    rootDir: chessPackageRootFromLoadFileModule(),
    fs: wallNodeFs(),
    layout: 'tree',
  }),
  clock: wallClock,
  timers: wallTimers,
  logger,
  pubsub: null,
});
logger.info(
  summary === null ? 'existing catalog preserved' : 'puzzles loaded',
  summary ?? {}
);
