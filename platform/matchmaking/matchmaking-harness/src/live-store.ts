// @io-wall-ok filesystem process
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import { ensurePostgresSchema } from '@platform/sql-client-postgres-shared/ensure-schema';
import { SqlClientImplAgnostic } from '@platform/sql-client-shared/impl-agnostic';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { HarnessStore } from './store';

export async function openLiveStore(): Promise<HarnessStore> {
  const dataDir = mkdtempSync(join(tmpdir(), 'matchmaking-'));
  const pg = await startEmulatesPostgres({
    port: await freePostgresPort(),
    dataDir,
  });
  const dbScope = createPostgresDbScope('example_lobby');
  const { pool, sqlClient } = createPgPool({
    connectionString: pg.url,
    dbScope,
    max: 6,
  });
  const close = async () => {
    try {
      await pool.end();
    } finally {
      try {
        await pg.stop();
      } finally {
        removeTree(dataDir, { whenLocked: 'leave' });
      }
    }
  };
  try {
    await ensurePostgresSchema(sqlClient, dbScope);
    await sqlClient.connect();
    const shared = new SqlClientImplAgnostic(sqlClient);
    return { backend: 'postgres-live', openClient: () => shared, close };
  } catch (error) {
    await close();
    throw error;
  }
}
