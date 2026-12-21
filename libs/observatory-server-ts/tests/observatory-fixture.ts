import { listOnlineNow } from '@libs/observatory-server-ts/online-now-list';
import type {
  ObservatoryPorts,
  SyntheticPopulationPort,
  SyntheticPopulationPortFactory,
  SyntheticUserOfAccount,
} from '@libs/observatory-server-ts/ports';
import type { OnlineNowFilter } from '@libs/observatory-shared-ts/live-session';
import { OBSERVATORY_TABLES } from '@libs/observatory-shared-ts/tables';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';

export function testPopulation() {
  const syntheticUsers = new Map<string, SyntheticUserOfAccount>();
  const watchesStarted: Record<string, string>[] = [];
  const port: SyntheticPopulationPort = {
    syntheticUsersOf: (_tx, accountIds) =>
      new Promise((resolve) => {
        resolve(
          new Map(
            accountIds.flatMap((id) => {
              const user = syntheticUsers.get(id);
              return user === undefined ? [] : [[id, user] as const];
            })
          )
        );
      }),
    recordWatchStarted: (_tx, watch) =>
      new Promise<void>((resolve) => {
        watchesStarted.push({ ...watch });

        resolve();
      }),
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
    presenceChanged: () =>
      new Promise<void>((resolve) => {
        notices.push('presence');

        resolve();
      }),
    frameChanged: () =>
      new Promise<void>((resolve) => {
        notices.push('frame');

        resolve();
      }),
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
