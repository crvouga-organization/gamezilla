import {
  RECONCILE_TARGET,
  reconcileOnce,
  reconcileTarget,
} from '@platform/db-schema-harness/reconcile-world';
import type {
  EngineName,
  Reconcile,
  World,
} from '@platform/db-schema-harness/reconcile-world-model';
import { versionAt } from '@platform/db-schema-harness/reconcile-world-model';
import type { ChainVersion } from '@platform/db-schema-harness/schema-chain';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { ident } from '@platform/sql-shared/sql';

const WANTED_BY_NOBODY = 'left_by_an_older_build';

function reconcileAs(
  world: World,
  version: number,
  schema: ChainVersion['schema']
): Promise<void> {
  const chain = world.chain.with(version, {
    ...versionAt(world, version),
    schema,
  });
  return reconcileOnce({ ...world, chain }, version);
}

const skipsIndexes: Reconcile = (world, version) => {
  const { snapshot, _declared } = versionAt(world, version).schema;
  return reconcileAs(world, version, {
    snapshot,
    _declared: { ..._declared, indexes: [] },
  });
};

const forgetsTheNewestColumn: Reconcile = (world, version) => {
  const { schema, tables } = versionAt(world, version);
  const { snapshot, _declared } = schema;
  const newest = tables[0]?.columns.at(-1)?.name;
  const columns = Object.entries(_declared.tables['w'] ?? {});
  const w = Object.fromEntries(columns.filter(([name]) => name !== newest));
  return reconcileAs(world, version, {
    snapshot,
    _declared: { ..._declared, tables: { ..._declared.tables, w } },
  });
};

const clearsRows: Reconcile = async (world, version) => {
  await reconcileOnce(world, version);
  await world.client.run(sql`DELETE FROM w`);
};

const emptiesFilledRows: Reconcile = async (world, version) => {
  await reconcileOnce(world, version);
  const { tables } = await world.introspect();
  if (tables.get('w')?.has('body') !== true) return;
  const filled = await world.client.query(
    sql<{ id: string }>`SELECT id FROM w WHERE body <> ''`
  );
  if (filled.length > 0) await world.client.run(sql`UPDATE w SET body = ''`);
};

const dropsRetiredColumns: Reconcile = async (world, version) => {
  await reconcileOnce(world, version);
  const { tables } = await world.introspect();
  for (const { name, retired } of versionAt(world, version).tables)
    for (const column of retired)
      if (tables.get(name)?.has(column.name) === true)
        await world.client.run(
          sql`ALTER TABLE ${ident(name)} DROP COLUMN ${ident(column.name)}`
        );
};

const dropsALeftoverTable: Reconcile = async (world, version) => {
  await world.client.run(sql`DROP TABLE IF EXISTS ${ident(WANTED_BY_NOBODY)}`);
  await reconcileOnce(world, version);
};

const countsRowsAgain: Reconcile = async (world, version) => {
  await reconcileOnce(world, version);
  await world.client.run(sql`UPDATE w SET updated_at = updated_at`);
};

const buildsWhatANewerBuildDeclares: Reconcile = (world, version) =>
  reconcileOnce(
    world,
    [...world.reconciled].some((other) => other > version)
      ? world.chain.length - 1
      : version
  );

const worksWithoutATransactionOn =
  (engine: EngineName): Reconcile =>
  (world, version) => {
    const { client } = world;
    const open: SqlClient = Object.create(client, {
      transaction: {
        value: (body: (tx: SqlClient) => unknown) => body(client),
      },
    });
    return reconcileOnce(
      world.engine === engine ? { ...world, client: open } : world,
      version
    );
  };

const defect = (
  name: string,
  breaks: string,
  parts: Parameters<typeof reconcileTarget>[1]
): KnownDefect => ({
  name,
  breaks: `reconcile.${breaks}`,
  faulty: reconcileTarget(`storage/reconcile@${name}`, parts),
  correct: RECONCILE_TARGET,
});

export const RETRY_DEFECTS: readonly KnownDefect[] = [
  defect('skips-indexes-on-retry', 'retryRestoresSchemaAndRows', {
    retry: skipsIndexes,
  }),
  defect('clears-rows-on-retry', 'retryRestoresSchemaAndRows', {
    retry: clearsRows,
  }),
];

export const RECONCILE_DEFECTS: readonly KnownDefect[] = [
  ...RETRY_DEFECTS,
  defect('drops-retired-columns', 'catalogOnlyGrows', {
    reconcile: dropsRetiredColumns,
  }),
  defect('no-transaction-on-a-device', 'failedReconcileLeavesNoTrace', {
    reconcile: worksWithoutATransactionOn('sqlite'),
  }),
  defect('no-transaction-on-a-server', 'tablePhaseIsAtomic', {
    reconcile: worksWithoutATransactionOn('postgres'),
  }),
  defect('empties-filled-rows', 'acknowledgedRowsSurvive', {
    reconcile: emptiesFilledRows,
  }),
  defect('forgets-the-newest-column', 'deployedVersionsStaySupported', {
    reconcile: forgetsTheNewestColumn,
  }),
  defect('drops-a-leftover-table', 'onlySafeStatementsRun', {
    reconcile: dropsALeftoverTable,
  }),
  defect('touches-every-row-each-time', 'successfulReconcileIsIdempotent', {
    reconcile: countsRowsAgain,
  }),
  defect(
    'builds-what-a-newer-build-declares',
    'olderBuildOnlyAddsWhatItDeclares',
    { reconcile: buildsWhatANewerBuildDeclares }
  ),
];
