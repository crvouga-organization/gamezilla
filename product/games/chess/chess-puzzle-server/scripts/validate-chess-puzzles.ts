// @io-wall-ok process
import { fileURLToPath } from 'node:url';
import {
  ChessPuzzleValidationJob,
  parsePuzzleValidationCli,
} from '@product/chess-puzzle-server/chess-puzzle-validation-job';
import { wallClock } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createLogger } from '@platform/logger-shared/logger';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { createRepoTreeObjectStore } from '@platform/object-store-node-fs-server/repo-tree-store';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';

const fs = wallNodeFs();
const repoRoot = fileURLToPath(new URL('../../../../..', import.meta.url));

const summary = await new ChessPuzzleValidationJob(
  parsePuzzleValidationCli(process.argv.slice(2)),
  {
    clock: wallClock,
    http: createGlobalHttpClient(),
    log: createLogger({ name: 'chess:validate-puzzles', now: wallClock.now }),
  },
  {
    configStore: createRepoTreeObjectStore({ rootDir: repoRoot }),
    sourceStore: createNodeFsObjectStore({ rootDir: '/', fs, layout: 'tree' }),
    cacheStoreForDir: (cacheDir) =>
      createNodeFsObjectStore({ rootDir: cacheDir, fs, layout: 'tree' }),
  }
).run();

process.stdout.write(`${JSON.stringify(summary)}\n`);
if (summary.invalid > 0) process.exitCode = 1;
