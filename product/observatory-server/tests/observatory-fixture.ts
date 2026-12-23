import { listOnlineNow } from '@product/observatory-server/online-now-list';
import type {
  ObservatoryPorts,
  SyntheticPopulationPort,
  SyntheticPopulationPortFactory,
  SyntheticUserOfAccount,
} from '@product/observatory-server/ports';
import type { OnlineNowFilter } from '@product/observatory-shared/live-session';
import { OBSERVATORY_TABLES } from '@product/observatory-shared/tables';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';

export function testPopulation() {
  const syntheticUsers = new Map<string, SyntheticUserOfAccount>();
  const watchesStarted: Record<string, string>[] = [];
  const port: SyntheticPopulationPort = {
    syntheticUsersOf: async (_tx, accountIds) =>
      new Map(
        accountIds.flatMap((id) => {
          const user = syntheticUsers.get(id);
          return user === undefined ? [] : [[id, user] as const];
        })
      ),
    recordWatchStarted: async (_tx, watch) => {
      watchesStarted.push({ ...watch });
    },
  };
  const factory: SyntheticPopulationPortFactory = () => port;
  return {
    port,
    factory,
    syntheticUsers,
    watchesStarted: () => [...watchesStarted],
  };
}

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
  const population = testPopulation();
  const notices: string[] = [];
  const ports: ObservatoryPorts = {
    clock,
    createId,
    population: population.port,
    presenceChanged: async () => {
      notices.push('presence');
    },
    frameChanged: async () => {
      notices.push('frame');
    },
  };
  return {
    db,
    clock,
    createId,
    ports,
    populationFactory: population.factory,
    syntheticUsers: population.syntheticUsers,
    onlineNow: (filter: OnlineNowFilter = 'everyone') =>
      listOnlineNow(db, population.port, { nowMs: clock.now(), filter }),
    watchesStarted: population.watchesStarted,
    notices: () => [...notices],
  };
}
