import { listOnlineNow } from '@libs/observatory-server-ts/online-now-list';
import type { ObservatoryPorts } from '@libs/observatory-server-ts/ports';
import { OBSERVATORY_TABLES } from '@libs/observatory-shared-ts/tables';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';

export async function observatoryFixture() {
  const { clock } = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  const { createId } = createHarnessIds(213);
  const db = SqlClientImplEmulatesSqlite.open({
    seed: 213,
    now: () => new Date(clock.now()),
  });
  await reconcileSqliteSchema(
    db,
    registerTables([...OBSERVATORY_TABLES, ...PROFILE_TABLES])
  );
  const notices: string[] = [];
  const ports: ObservatoryPorts = {
    clock,
    createId,
    presenceChanged: async () => {
      notices.push('presence');
    },
  };
  return {
    db,
    clock,
    createId,
    ports,
    onlineNow: () => listOnlineNow(db, clock.now()),
    notices: () => [...notices],
  };
}
