import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { listOnlineNow } from '@product/observatory-server/online-now-list';
import type { ObservatoryPorts } from '@product/observatory-server/ports';
import { OBSERVATORY_TABLES } from '@product/observatory-shared/tables';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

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
    askForPlace: async () => undefined,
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
