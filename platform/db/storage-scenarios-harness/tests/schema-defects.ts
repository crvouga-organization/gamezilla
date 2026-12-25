import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { DeclaredSchema, Reconcile } from '../src/catalog-store';
import { SCHEMA_TARGET, schemaTarget } from '../src/schema-target';

type ReconcileOf = (reconcile: Reconcile) => Reconcile;

const SCOPE = new PostgresDbScope('public');

const isPostgres = (client: SqlClient): boolean => 'dbScope' in client;

type Statements = Readonly<Record<string, Sql<unknown>>>;

const DROP: Statements = {
  body: sql`ALTER TABLE w DROP COLUMN body`,
  c1: sql`ALTER TABLE w DROP COLUMN c1`,
  c2: sql`ALTER TABLE w DROP COLUMN c2`,
};
const FILL: Statements = {
  c1: sql`UPDATE w SET c1 = 0`,
  c2: sql`UPDATE w SET c2 = 0`,
  c3: sql`UPDATE w SET c3 = 0`,
};
const DEMAND: Statements = {
  c1: sql`ALTER TABLE w ALTER COLUMN c1 SET NOT NULL`,
  c2: sql`ALTER TABLE w ALTER COLUMN c2 SET NOT NULL`,
  c3: sql`ALTER TABLE w ALTER COLUMN c3 SET NOT NULL`,
};

const chosenFrom = (
  statements: Statements,
  columns: readonly string[]
): readonly Sql<unknown>[] =>
  columns.flatMap((column) => statements[column] ?? []);

const filledColumns = ({ _declared }: DeclaredSchema): readonly string[] =>
  Object.entries(_declared.tables['w'] ?? {}).flatMap(([name, { backfill }]) =>
    backfill === undefined ? [] : [name]
  );

const retiredColumns = ({ _declared }: DeclaredSchema): readonly string[] =>
  [..._declared.retiredColumns].flatMap(([key, { name }]) =>
    key.startsWith('w.') ? [name] : []
  );

const runAll = async (
  client: SqlClient,
  statements: readonly Sql<unknown>[]
): Promise<void> => {
  await Promise.all(statements.map((statement) => client.run(statement)));
};

const hidesAFailedStart: ReconcileOf = (reconcile) => (client, schema) =>
  reconcile(client, schema).catch(() => undefined);

const removesRetiredColumns: ReconcileOf =
  (reconcile) => async (client, schema) => {
    await reconcile(client, schema);
    await runAll(client, chosenFrom(DROP, retiredColumns(schema)));
  };

const fillsEveryRowAgain: ReconcileOf =
  (reconcile) => async (client, schema) => {
    await reconcile(client, schema);
    await runAll(client, chosenFrom(FILL, filledColumns(schema)));
  };

const skipsTheValueForEarlierRows: ReconcileOf =
  (reconcile) => (client, schema) => {
    const { tables } = schema._declared;
    const withoutValues = Object.fromEntries(
      Object.entries(tables).map(([table, columns]) => [
        table,
        Object.fromEntries(
          Object.entries(columns).map(([name, { type }]) => [name, { type }])
        ),
      ])
    );
    return reconcile(client, {
      snapshot: schema.snapshot,
      _declared: { ...schema._declared, tables: withoutValues },
    });
  };

const demandsItsColumns: ReconcileOf =
  (reconcile) => async (client, schema) => {
    await reconcile(client, schema);
    if (isPostgres(client))
      await runAll(client, chosenFrom(DEMAND, filledColumns(schema))).catch(
        () => undefined
      );
  };

const startsWithoutTheLock: ReconcileOf = (reconcile) => (client, schema) =>
  isPostgres(client)
    ? reconcilePostgresSchema(client, schema, SCOPE, {
        indexPhase: 'inline',
        skipAdvisoryLock: true,
      })
    : reconcile(client, schema);

const changesAnIndexEveryTime: ReconcileOf = (reconcile) => {
  const seen = { starts: 0 };
  return async (client, schema) => {
    await reconcile(client, schema);
    seen.starts += 1;
    await client.run(
      seen.starts % 2 === 0
        ? sql`DROP INDEX IF EXISTS again`
        : sql`CREATE INDEX IF NOT EXISTS again ON w (created_at)`
    );
  };
};

const marksThatItIsRunning: ReconcileOf =
  (reconcile) => async (client, schema) => {
    await client.run(sql`CREATE TABLE schema_is_changing (id text)`);
    await reconcile(client, schema);
    await client.run(sql`DROP TABLE schema_is_changing`);
  };

const defect = (
  name: string,
  breaks: string,
  reconcileOf: ReconcileOf
): KnownDefect => ({
  name,
  breaks: `schema.${breaks}`,
  faulty: schemaTarget(`storage/schema@${name}`, { reconcileOf }),
  correct: SCHEMA_TARGET,
});

export const SCHEMA_DEFECTS: readonly KnownDefect[] = [
  defect(
    'hides-a-failed-start',
    'a-completed-start-has-what-it-declares',
    hidesAFailedStart
  ),
  defect(
    'removes-retired-columns',
    'nothing-that-works-is-removed',
    removesRetiredColumns
  ),
  defect(
    'fills-every-row-again',
    'rows-survive-every-start',
    fillsEveryRowAgain
  ),
  defect(
    'skips-the-value-for-earlier-rows',
    'earlier-rows-get-the-declared-value',
    skipsTheValueForEarlierRows
  ),
  defect(
    'demands-its-columns',
    'live-versions-keep-working',
    demandsItsColumns
  ),
  defect(
    'starts-without-the-lock',
    'servers-can-start-at-once',
    startsWithoutTheLock
  ),
  defect(
    'changes-an-index-every-time',
    'a-second-start-changes-nothing',
    changesAnIndexEveryTime
  ),
  defect(
    'marks-that-it-is-running',
    'an-interrupted-start-can-be-finished',
    marksThatItIsRunning
  ),
];
