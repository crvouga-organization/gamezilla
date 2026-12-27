import { assert } from '@platform/assert-shared/singleton';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import {
  retryingConflicts,
  timerBackoff,
} from '@platform/sql-client-shared/conflict-retry';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import {
  createFaultRecorder,
  type FaultRecorder,
  type FaultSites,
} from '@platform/test-runtime-shared/fault-sites';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { watchCatalogFaults } from './catalog-store';
import type { PostgresCluster, Schedule } from './postgres-cluster';
import { createCommitFaults, createPostgresCluster } from './postgres-cluster';
import type { Prepare } from './sqlite-device';
import { createSqliteDevice } from './sqlite-device';
import { STORE_FAULTS } from './store-faults';

export const ENGINES = ['postgres', 'postgres-pooler', 'sqlite'] as const;
export type Engine = (typeof ENGINES)[number];

export type StoreParts = {
  readonly openSqlite?: () => SqlClient;
  readonly connectionOf?: (connection: PostgresSqlClient) => PostgresSqlClient;
  readonly clientOf?: (client: SqlClient) => SqlClient;
};

type Connected = {
  readonly client: Promise<SqlClient>;
  readonly isReachable: () => boolean;
};

export type Store = {
  readonly connectionOf: (caller: number) => Connected;
  readonly committed: <Row extends Record<string, unknown>>(
    query: Sql<Row>
  ) => Promise<readonly Row[]>;
  readonly isLocked: () => Promise<boolean>;
  readonly loseNextCommitAnswerOf:
    | ((caller: number, at?: number) => void)
    | null;
  readonly refuseNextCommit: ((at?: number) => void) | null;
  readonly breakConnection: ((caller: number) => void) | null;
  readonly watchFaults: (initial?: boolean) => () => FaultSites;
  readonly failStatement: ((at: number, timing?: 'immediate') => void) | null;
  readonly restart: () => Promise<void>;
  readonly calm: () => void;
  readonly close: () => Promise<void>;
};

type HowToOpen = {
  readonly engine: Engine;
  readonly prepare: Prepare;
  readonly session: Session;
  readonly parts: StoreParts;
};

type LinkedClient = Connected & {
  readonly cut: () => void;
  readonly hasOpenLink: () => boolean;
};

const READ_CONNECTIONS = 2;
const sameConnection = (connection: PostgresSqlClient): PostgresSqlClient =>
  connection;
const sameClient = (client: SqlClient): SqlClient => client;

function nameOf(caller: number): string {
  return `server-${String(caller)}`;
}

function connectTo(
  cluster: PostgresCluster,
  { ports }: Session,
  { connectionOf = sameConnection, clientOf = sameClient }: StoreParts,
  how: { readonly name: string; readonly pooled: boolean }
): LinkedClient {
  const { client, isOpen, hasOpenLink, cut } = cluster.connect({
    ...how,
    connections: READ_CONNECTIONS,
    connectionOf,
  });
  const backoff = timerBackoff({
    setTimeout: (task, ms) => ports.timers.setTimeout(task, ms),
    random: ports.random,
  });
  return {
    client: client.then((opened) =>
      clientOf(retryingConflicts(opened, backoff))
    ),
    isReachable: isOpen,
    hasOpenLink,
    cut,
  };
}

function monitorStore(
  recorder: FaultRecorder,
  restart: Store['restart'],
  connections?: ReadonlyMap<number, LinkedClient>
): Pick<Store, 'restart' | 'watchFaults'> {
  return {
    restart: async () => {
      await restart();
      recorder.visit('databaseRestarts', [], true);
    },
    watchFaults: (initial) => {
      const finish = watchCatalogFaults(
        recorder,
        initial ?? false,
        Object.keys(STORE_FAULTS)
      );
      return () => {
        if (connections)
          for (const [caller, link] of connections)
            if (link.hasOpenLink())
              recorder.visit('connectionBreaks', [caller], false, 'after');
        return finish();
      };
    },
  };
}

async function openPostgresStore(
  { session, prepare, parts, engine }: HowToOpen,
  schedule: Schedule
): Promise<Store> {
  const pooled = engine === 'postgres-pooler';
  const setup = SqlClientImplEmulatesPostgres.open({
    installSqliteCompat: false,
  });
  await prepare(setup);
  const recorder = createFaultRecorder();
  const callers = new Map<string, number>();
  const cluster = createPostgresCluster(
    setup.rawDb,
    schedule,
    (name, result) => {
      const caller = callers.get(name);
      assert.defined(caller, 'a store connection has a caller');
      commits.observe(caller, result);
    }
  );
  const commits = createCommitFaults(recorder, cluster, nameOf);
  const connected = new Map<number, LinkedClient>();
  return {
    connectionOf: (caller) => {
      const existing = connected.get(caller);
      if (existing?.isReachable() === true) return existing;
      const name = nameOf(caller);
      callers.set(name, caller);
      const opened = connectTo(cluster, session, parts, { name, pooled });
      connected.set(caller, opened);
      return opened;
    },
    committed: (query) => Promise.resolve(cluster.committed(query)),
    isLocked: () => Promise.resolve(false),
    loseNextCommitAnswerOf: commits.loseNextCommitAnswerOf,
    refuseNextCommit: commits.refuseNextCommit,
    breakConnection: (caller) => {
      const connection = connected.get(caller);
      if (!connection?.hasOpenLink()) return;
      connection.cut();
      recorder.visit('connectionBreaks', [caller], true);
    },
    failStatement: null,
    ...monitorStore(
      recorder,
      async () => {
        commits.calm();
        cluster.restart();
      },
      connected
    ),
    calm: commits.calm,
    close: cluster.close,
  };
}

function openSqliteStore(
  { prepare, parts: { clientOf = sameClient, openSqlite } }: HowToOpen,
  schedule: Schedule
): Store {
  const recorder = createFaultRecorder();
  const device = createSqliteDevice(prepare, schedule, recorder, openSqlite);
  return {
    connectionOf: () => {
      const { client, isOn } = device.current();
      return { client: client.then(clientOf), isReachable: isOn };
    },
    committed: (query) => device.committed((client) => client.query(query)),
    isLocked: device.isLocked,
    loseNextCommitAnswerOf: null,
    refuseNextCommit: null,
    breakConnection: null,
    ...monitorStore(recorder, device.restart),
    failStatement: device.failStatement,
    calm: device.calm,
    close: device.close,
  };
}

export async function openStore(
  how: HowToOpen,
  schedule: Schedule
): Promise<Store> {
  assert.ok(ENGINES.includes(how.engine), `${how.engine} is not an engine`);
  return how.engine === 'sqlite'
    ? openSqliteStore(how, schedule)
    : openPostgresStore(how, schedule);
}
