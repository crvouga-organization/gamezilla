import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import type { StoredIndex } from '@pkgs/db-schema-root-harness-ts/probe-statements';
import type { ChainVersion } from '@pkgs/db-schema-root-harness-ts/schema-chain';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { Schedule } from './postgres-cluster';
import { createPostgresCluster, databaseWith } from './postgres-cluster';
import { createSqliteDevice } from './sqlite-device';
import type { IndexFacts, RowFacts, StoredSchema } from './stored-schema';

export type DeclaredSchema = ChainVersion['schema'];
export type Reconcile = (
  client: SqlClient,
  schema: DeclaredSchema
) => Promise<void>;

type SchemaConnection = {
  readonly client: Promise<SqlClient>;
  readonly isReachable: () => boolean;
  readonly close: () => Promise<void>;
};

export type SchemaStore = {
  readonly connect: (server: number) => SchemaConnection;
  readonly reconcile: Reconcile;
  readonly stored: () => Promise<StoredSchema>;
  readonly indexesNow: () => readonly IndexFacts[];
  readonly isLocked: () => Promise<boolean>;
  readonly crash: (server: number, after: number) => void;
  readonly loseNextCommitAnswerOf: ((server: number) => void) | null;
  readonly interruptNextIndexBuild: (() => void) | null;
  readonly restart: () => Promise<void>;
  readonly calm: () => void;
  readonly close: () => Promise<void>;
};

const SCOPE = new PostgresDbScope('public');

type ColumnRow = {
  readonly table_name: string;
  readonly column_name: string;
  readonly data_type: string;
};
type StoredRow = RowFacts & { readonly id: string };

const COLUMNS = sql<ColumnRow>`SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public'`;
const ROWS = sql<StoredRow>`SELECT * FROM w`;

const DEFINITION =
  /^CREATE (UNIQUE )?INDEX \S+ ON (?:public\.)?(\w+)(?: USING btree)? \(([^)]*)\)/;

function indexFacts({ name, valid, definition }: StoredIndex): IndexFacts {
  const [, unique, table = '', columns = ''] =
    DEFINITION.exec(definition) ?? [];
  return { name, table, columns, unique: unique !== undefined, valid };
}

function factsOf(
  columns: readonly ColumnRow[],
  indexes: readonly StoredIndex[],
  rows: readonly StoredRow[]
): StoredSchema {
  return {
    columns: new Map(
      columns.map((row) => [
        `${row.table_name}.${row.column_name}`,
        row.data_type,
      ])
    ),
    indexes: indexes.map(indexFacts),
    rows: new Map(rows.map((row) => [row.id, row])),
  };
}

export function openPostgresSchema(schedule: Schedule): SchemaStore {
  const cluster = createPostgresCluster(databaseWith([]), schedule);
  const crashes = new Map<number, number>();
  const nameOf = (server: number): string => `server-${String(server)}`;
  return {
    connect: (server) => {
      const { client, isOpen, cutAfter } = cluster.connect({
        name: nameOf(server),
        pooled: false,
        connections: 1,
        connectionOf: (connection) => connection,
      });
      const after = crashes.get(server);
      crashes.delete(server);
      if (after !== undefined) cutAfter(after);
      return {
        client,
        isReachable: isOpen,
        close: async () => {
          if (isOpen()) await (await client).disconnect();
        },
      };
    },
    reconcile: (client, schema) =>
      reconcilePostgresSchema(client, schema, SCOPE, { indexPhase: 'inline' }),
    stored: async () => {
      const columns = cluster.committed(COLUMNS);
      const hasRows = columns.some(({ table_name }) => table_name === 'w');
      return factsOf(
        columns,
        cluster.indexes(),
        hasRows ? cluster.committed(ROWS) : []
      );
    },
    indexesNow: () => cluster.indexes().map(indexFacts),
    isLocked: () => Promise.resolve(false),
    crash: (server, after) => {
      crashes.set(server, after);
    },
    loseNextCommitAnswerOf: (server) =>
      cluster.loseNextCommitAnswerOf(nameOf(server)),
    interruptNextIndexBuild: cluster.interruptNextIndexBuild,
    restart: async () => cluster.restart(),
    calm: () => {
      crashes.clear();
      cluster.calm();
    },
    close: cluster.close,
  };
}

async function readSqlite(client: SqlClient): Promise<StoredSchema> {
  const objects = await client.query(
    sql<{
      type: string;
      name: string;
      sql: string | null;
    }>`SELECT type, name, sql FROM sqlite_master`
  );
  const columns = await client.query(
    sql<ColumnRow>`SELECT m.name AS table_name, p.name AS column_name, p.type AS data_type FROM sqlite_master m CROSS JOIN pragma_table_info(m.name) p WHERE m.type = 'table'`
  );
  const hasRows = objects.some(({ name }) => name === 'w');
  return factsOf(
    columns,
    objects.flatMap(({ type, name, sql: definition }) =>
      type === 'index' && definition !== null
        ? [{ name, valid: true, definition }]
        : []
    ),
    hasRows ? await client.query(ROWS) : []
  );
}

export function openSqliteSchema(schedule: Schedule): SchemaStore {
  const device = createSqliteDevice(() => Promise.resolve(), schedule);
  return {
    connect: () => {
      const { client, isOn } = device.current();
      return { client, isReachable: isOn, close: () => Promise.resolve() };
    },
    reconcile: reconcileSqliteSchema,
    stored: () => device.committed(readSqlite),
    indexesNow: () => [],
    isLocked: device.isLocked,
    crash: (_server, after) => device.failStatement(after + 1),
    loseNextCommitAnswerOf: null,
    interruptNextIndexBuild: null,
    restart: device.restart,
    calm: device.calm,
    close: device.close,
  };
}
