// @io-wall-ok process
import { join } from 'node:path';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import { createNodeFsObjectStore } from '@pkgs/object-store-node-fs-server-ts/impl-node-fs';
import { wallNodeFs } from '@pkgs/object-store-node-fs-server-ts/wall-node-fs';
import { ensureHarnessEmulatesPostgresSeedBuffer } from '@pkgs/sql-client-root-harness-ts/boot-harness-emulates-postgres';
import type { HarnessComposition } from './composition';
import { compositionMigratePostgres } from './migrate-composition';
import { harnessPostgresSeedFingerprintSource } from './postgres-seed-fingerprint';
import { withSeedRebuildLock } from './seed-rebuild-lock';

const REPO_ROOT = join(__dirname, '../../..');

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
