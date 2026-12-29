import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { Sql } from '@platform/sql-shared/sql';
import {
  openConformanceDb,
  uniqueTables,
} from '@product/permissions-shared/world';

export type Flavour = 'sqlite' | 'postgres';

export type TestDb = Awaited<ReturnType<typeof openConformanceDb>>;

type Row = Record<string, unknown>;

const dated = ([column, value]: [string, unknown]) => [
  column,
  column.endsWith('_at') && typeof value === 'string' ? new Date(value) : value,
];

function withDatesAsTheLiveDriverGivesThem(client: TestDb): TestDb {
  return new Proxy(client, {
    get(inner, key) {
      if (key === 'query')
        return async (query: Sql<Row>) =>
          (await inner.query(query)).map((row) =>
            Object.fromEntries(Object.entries(row).map(dated))
          );
      if (key === 'transaction')
        return (
          run: (tx: TestDb) => Promise<unknown>,
          mode?: Parameters<TestDb['transaction']>[1]
        ) =>
          inner.transaction(
            (tx) => run(withDatesAsTheLiveDriverGivesThem(tx)),
            mode
          );
      const value: unknown = Reflect.get(inner, key, inner);
      return typeof value === 'function' ? value.bind(inner) : value;
    },
  });
}

export async function openTables(
  flavour: Flavour,
  tables: Parameters<typeof openConformanceDb>[0]
): Promise<TestDb> {
  if (flavour === 'sqlite') return openConformanceDb(tables);
  const db = SqlClientImplEmulatesPostgres.open({ seed: 1 });
  await db.connect();
  await reconcilePostgresSchema(
    db,
    registerTables(uniqueTables(tables)),
    db.dbScope,
    { skipAdvisoryLock: true }
  );
  return withDatesAsTheLiveDriverGivesThem(db);
}
