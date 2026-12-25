// @io-wall-ok process
import { join } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { ensureHarnessEmulatesPostgresSeedBuffer } from '@platform/sql-client-harness/boot-harness-emulates-postgres';
import type { HarnessComposition } from './composition';
import { compositionMigratePostgres } from './migrate-composition';
import { harnessPostgresSeedFingerprintSource } from './postgres-seed-fingerprint';
import { withSeedRebuildLock } from './seed-rebuild-lock';

const REPO_ROOT = join(__dirname, '../../../..');

function cacheDir(): string {
  return join(process.cwd(), '.cache');
}

function seedKey(composition: HarnessComposition): string {
  return `harness-seed-${composition.name}.pgmm.json`;
}

export async function ensureHarnessEmulatesPostgresSeed(
  composition: HarnessComposition
): Promise<{
  readonly seedBytes: Uint8Array;
  readonly didMigrate: boolean;
}> {
  const root = cacheDir();
  const key = seedKey(composition);
  return ensureHarnessEmulatesPostgresSeedBuffer({
    store: createNodeFsObjectStore({
      rootDir: root,
      fs: wallNodeFs(),
      layout: 'tree',
    }),
    seedKey: key,
    fingerprintSource: await harnessPostgresSeedFingerprintSource(
      REPO_ROOT,
      composition
    ),
    now: wallClock.now,
    exclusive: (fn) => withSeedRebuildLock(root, key, fn),
    migrate: async ({ sqlClient, pool }) => {
      await compositionMigratePostgres(composition)({
        sqlClient,
        pool,
        now: wallClock.now,
      });
    },
  });
}
