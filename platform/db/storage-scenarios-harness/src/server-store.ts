import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { SqlClientImplEmulatesPostgres } from '@pkgs/sql-client-postgres-server-ts/impl-emulates-postgres';
import {
  retryingConflicts,
  timerBackoff,
} from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { PostgresCluster, Schedule } from './postgres-cluster';
import { createPostgresCluster } from './postgres-cluster';
import type { Prepare } from './sqlite-device';
import { createSqliteDevice } from './sqlite-device';

export const ENGINES = ['postgres', 'postgres-pooler', 'sqlite'] as const;
export type Engine = (typeof ENGINES)[number];

export type StoreParts = {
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
  readonly loseNextCommitAnswerOf: ((caller: number) => void) | null;
  readonly refuseNextCommit: (() => void) | null;
  readonly breakConnection: ((caller: number) => void) | null;
  readonly failStatement: ((at: number) => void) | null;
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

type LinkedClient = Connected & { readonly cut: () => void };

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
  const { client, isOpen, cut } = cluster.connect({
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
    cut,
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
  const cluster = createPostgresCluster(setup.rawDb, schedule);
  const connected = new Map<number, LinkedClient>();
  return {
    connectionOf: (caller) => {
      const existing = connected.get(caller);
      if (existing?.isReachable() === true) return existing;
      const name = nameOf(caller);
      const opened = connectTo(cluster, session, parts, { name, pooled });
      connected.set(caller, opened);
      return opened;
    },
    committed: (query) => Promise.resolve(cluster.committed(query)),
    isLocked: () => Promise.resolve(false),
    loseNextCommitAnswerOf: (caller) =>
      cluster.loseNextCommitAnswerOf(nameOf(caller)),
    refuseNextCommit: cluster.refuseNextCommit,
    breakConnection: (caller) => connected.get(caller)?.cut(),
    failStatement: null,
    restart: async () => cluster.restart(),
    calm: cluster.calm,
    close: cluster.close,
  };
}

function openSqliteStore(
  { prepare, parts: { clientOf = sameClient } }: HowToOpen,
  schedule: Schedule
): Store {
  const device = createSqliteDevice(prepare, schedule);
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
    failStatement: device.failStatement,
    restart: device.restart,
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
