import { Database } from 'bun:sqlite';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import { SqlClientImplAgnostic } from '@platform/sql-client-shared/impl-agnostic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import type { MatchmakingHarnessBackend } from './api';
import { openLiveStore } from './live-store';

export type HarnessStore = {
  readonly backend: MatchmakingHarnessBackend;
  readonly openClient: () => SqlClient;
  readonly close: () => Promise<void>;
};

export async function openHarnessStore(
  backend: MatchmakingHarnessBackend
): Promise<HarnessStore> {
  if (backend === 'postgres-live') return openLiveStore();
  if (backend === 'sqlite') {
    const db = new Database(':memory:');
    const shared = new SqlClientImplAgnostic(new SqlClientImplBunSqlite(db));
    return {
      backend,
      openClient: () => shared,
      close: async () => {
        db.close(false);
      },
    };
  }
  const client = SqlClientImplEmulatesPostgres.open({ seed: 1 });
  await client.connect();
  const shared = new SqlClientImplAgnostic(client);
  return {
    backend,
    openClient: () => shared,
    close: () => client.disconnect(),
  };
}
