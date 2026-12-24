import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { parseEmulatesPostgresSnapshotEnvelope } from '@platform/sql-client-postgres-shared/emulates-postgres-snapshot';
import { ensureHarnessEmulatesPostgresSeed } from './boot-harness-emulates-postgres';
import { bootHarnessPostgres } from './boot-harness-postgres';
import type { HarnessComposition } from './composition';

export async function isolatedPostgres(composition: HarnessComposition) {
  const store = new ObjectStoreImplInMemory();
  const { seedBytes } = await ensureHarnessEmulatesPostgresSeed(composition);
  await store.put(
    'database.pgmm',
    parseEmulatesPostgresSnapshotEnvelope(seedBytes),
    'application/octet-stream'
  );
  const server = await startEmulatesPostgres({ port: 0, store });
  try {
    const handle = await bootHarnessPostgres(server.url);
    return {
      ...handle,
      async stop() {
        try {
          await handle.stop();
        } finally {
          await server.stop();
        }
      },
    };
  } catch (error) {
    await server.stop();
    throw error;
  }
}
