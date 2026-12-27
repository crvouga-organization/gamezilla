import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { StoredIndex } from '@platform/db-schema-harness/probe-statements';
import type { ChainVersion } from '@platform/db-schema-harness/schema-chain';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import sql from '@platform/sql-shared/sql';
import {
  createFaultRecorder,
  createFaultSlot,
  type FaultRecorder,
  type FaultSites,
} from '@platform/test-runtime-shared/fault-sites';
import type { Database } from 'emulates/postgres';
import {
  createCommitFaults,
  createPostgresCluster,
  databaseWith,
  type PostgresCluster,
  type Schedule,
} from './postgres-cluster';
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
  readonly loseNextCommitAnswerOf:
    | ((server: number, at?: number) => void)
    | null;
  readonly interruptNextIndexBuild: ((at?: number) => void) | null;
  readonly watchFaults: (
    initial: boolean,
    actions: readonly string[]
  ) => () => FaultSites;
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

const build = { action: 'indexBuildIsInterrupted' };

function inRange(value: unknown, limit: number) {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value < limit
  );
}

function optionalPosition(args: ScenarioStep['args'], index: number) {
  const value = args[index];
  return (
    args.length === index ||
    (args.length === index + 1 &&
      typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value > 1)
  );
}

export function acceptsCatalogFault(
  { action, args }: ScenarioStep,
  servers: number
): boolean | undefined {
  const [first, second] = args;
  if (action === 'serverCrashes')
    return (
      args.length === 2 &&
      inRange(first, servers) &&
      inRange(second, Number.MAX_SAFE_INTEGER)
    );
  if (action === 'commitAnswerIsLost')
    return inRange(first, servers) && optionalPosition(args, 1);
  if (action === build.action) return optionalPosition(args, 0);
  if (action === 'databaseRestarts') return args.length === 0;
  return undefined;
}

export function watchCatalogFaults(
  recorder: FaultRecorder,
  initial: boolean,
  actions: readonly string[]
) {
  const finish = recorder.watch(...actions);
  return (): FaultSites => {
    const sites = finish();
    const restarts = [...(sites['databaseRestarts'] ?? [])];
    if (initial) restarts.push({ args: [], placement: 'initial' });
    restarts.push({ args: [], placement: 'after' });
    return { ...sites, databaseRestarts: restarts };
  };
}

const nameOf = (server: number) => `server-${String(server)}`;

function catalogConnections(recorder: FaultRecorder) {
  const servers = new Map<string, number>();
  const crashes = new Map<number, number>();
  return {
    caller: (name: string) => present(servers.get(name), 'catalog server'),
    clearCrashes: () => crashes.clear(),
    connect(server: number, connect: PostgresCluster['connect']) {
      const name = nameOf(server);
      servers.set(name, server);
      const cut = crashes.get(server);
      crashes.delete(server);
      const firstConnection = recorder.count(`connection:${name}`) === 1;
      return connect({
        name,
        pooled: false,
        connections: 1,
        connectionOf: (connection) => connection,
        cutBeforeBurst(after) {
          const fired = cut === after;
          if (fired || (firstConnection && cut === undefined))
            recorder.visit('serverCrashes', [server, after], fired);
          return fired;
        },
      });
    },
    crash(server: number, after: number) {
      crashes.set(server, after);
    },
  };
}

function buildFaults(
  recorder: FaultRecorder,
  interrupt: PostgresCluster['interruptNextIndexBuild']
) {
  const builds = createFaultSlot<true>(recorder);
  let rule: ReturnType<typeof builds.take> = null;

  function install() {
    rule = builds.take();
    if (rule) interrupt();
  }

  return {
    arm(at = 1) {
      if (rule && at > 1) interrupt(false);
      builds.expect(true, build, at);
      install();
    },
    observe(interrupted: boolean) {
      if (interrupted) {
        rule?.fire();
        rule = null;
      } else if (builds.pending()) {
        install();
      } else if (!rule) builds.offer(build.action, [build]);
    },
    calm() {
      rule = null;
      builds.calm();
    },
  };
}

export function createPostgresCatalog(database: Database, schedule: Schedule) {
  const recorder = createFaultRecorder();
  const servers = catalogConnections(recorder);
  let restarted = false;
  const cluster = createPostgresCluster(
    database,
    schedule,
    (name, result) => {
      if (!restarted) commits.observe(servers.caller(name), result);
    },
    (interrupted) => {
      if (!restarted) builds.observe(interrupted);
    }
  );
  const commits = createCommitFaults(recorder, cluster, nameOf);
  const builds = buildFaults(recorder, cluster.interruptNextIndexBuild);

  function clearRules() {
    builds.calm();
    commits.calm();
  }

  return {
    indexes: cluster.indexes,
    committed: cluster.committed,
    close: cluster.close,
    connect: (server: number) => servers.connect(server, cluster.connect),
    crash: servers.crash,
    loseNextCommitAnswerOf: commits.loseNextCommitAnswerOf,
    interruptNextIndexBuild: builds.arm,
    restart() {
      clearRules();
      cluster.restart();
      restarted = true;
      recorder.visit('databaseRestarts', [], true);
    },
    calm() {
      servers.clearCrashes();
      clearRules();
    },
    watchFaults(initial: boolean, actions: readonly string[]) {
      restarted = false;
      return watchCatalogFaults(recorder, initial, actions);
    },
  };
}

export function openPostgresSchema(schedule: Schedule): SchemaStore {
  const cluster = createPostgresCatalog(databaseWith([]), schedule);
  return {
    connect: (server) => {
      const { client, isOpen } = cluster.connect(server);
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
    crash: cluster.crash,
    loseNextCommitAnswerOf: cluster.loseNextCommitAnswerOf,
    interruptNextIndexBuild: cluster.interruptNextIndexBuild,
    watchFaults: cluster.watchFaults,
    restart: async () => cluster.restart(),
    calm: cluster.calm,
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
  const recorder = createFaultRecorder();
  let firstServer: number | undefined;
  let crashServer: number | undefined;
  return {
    connect: (server) => {
      firstServer ??= server;
      const { client, isOn } = device.current();
      return { client, isReachable: isOn, close: () => Promise.resolve() };
    },
    reconcile: reconcileSqliteSchema,
    stored: () => device.committed(readSqlite),
    indexesNow: () => [],
    isLocked: device.isLocked,
    crash: (server, after) => {
      crashServer = server;
      device.failStatement(after + 1);
    },
    loseNextCommitAnswerOf: null,
    interruptNextIndexBuild: null,
    watchFaults(initial, actions) {
      firstServer = undefined;
      const finish = watchCatalogFaults(recorder, initial, actions);
      const statements = device.watchFaults();
      return () => {
        for (const { args, fired } of statements()['statementFails'] ?? []) {
          const [at] = args;
          const server = fired ? crashServer : firstServer;
          assert.defined(server, 'SQLite statement caller');
          assert.number(at, 'SQLite statement position');
          recorder.visit('serverCrashes', [server, at - 1], fired === true);
          if (fired) break;
        }
        return finish();
      };
    },
    restart: async () => {
      await device.restart();
      recorder.visit('databaseRestarts', [], true);
    },
    calm: device.calm,
    close: device.close,
  };
}
