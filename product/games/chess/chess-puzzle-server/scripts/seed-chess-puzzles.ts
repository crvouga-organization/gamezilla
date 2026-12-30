// @io-wall-ok random process
import { fileURLToPath } from 'node:url';
import { assert } from '@platform/assert-shared/singleton';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { createRepoTreeObjectStore } from '@platform/object-store-node-fs-server/repo-tree-store';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { ChessPuzzleSeeder } from '@product/chess-puzzle-server/chess-puzzle-seeder';
import {
  formatPostgresStorageLimitError,
  isPostgresStorageLimitError,
} from '@product/chess-puzzle-server/defer-indexes';

const fs = wallNodeFs();
const repoRoot = fileURLToPath(new URL('../../../../..', import.meta.url));

await ChessPuzzleSeeder.fromArgv(
  process.argv.slice(2),
  {
    clock: wallClock,
    timers: wallTimers,
    createId: () => crypto.randomUUID(),
    http: createGlobalHttpClient(),
  },
  {
    configStore: createRepoTreeObjectStore({ rootDir: repoRoot }),
    sourceStore: createNodeFsObjectStore({
      rootDir: '/',
      fs,
      layout: 'tree',
    }),
    cacheStoreForDir: (cacheDir) =>
      createNodeFsObjectStore({
        rootDir: cacheDir,
        fs,
        layout: 'tree',
      }),
  }
)
  .run()
  .catch((error: unknown) => {
    if (isPostgresStorageLimitError(error)) {
      assert.fail(formatPostgresStorageLimitError(), { error });
    }
    assert.fail('seed:puzzles failed', { error });
  });
