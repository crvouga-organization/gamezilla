import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { SqlClientImplPg } from '@pkgs/sql-client-postgres-shared-ts/impl-pg';
import { SqlClientImplPgClient } from '@pkgs/sql-client-postgres-shared-ts/impl-pg-client';
import type { PgExecutor } from '@pkgs/sql-client-postgres-shared-ts/impl-pg-shared';
import { pgRawQueryWithSearchPathPin } from '@pkgs/sql-client-postgres-shared-ts/impl-pg-shared';
import type {
  Client,
  Pool,
  PoolClient,
} from '@pkgs/sql-client-postgres-shared-ts/pg-types';
import {
  adaptPgQuery,
  leasePgQuery,
} from '@pkgs/sql-client-postgres-shared-ts/query-adapter';
import { sanitizePostgresUrlForNodePg } from '@pkgs/sql-client-postgres-shared-ts/sanitize-url-for-node-pg';
import { pgSessionGate } from '@pkgs/sql-client-postgres-shared-ts/session-gate';
import {
  pinAndVerifyPgSessionSchema,
  postgresRejectsStartupSearchPathOption,
  setPgSessionSchema,
  withPostgresSearchPathOption,
} from '@pkgs/sql-client-postgres-shared-ts/session-schema';
import type { PostgresSqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { quotePgIdent } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { Client as PgClient, Pool as PgPool } from 'pg';
import { type HedgedOpenTimers, openHedgedPool } from './hedged-open';
import { type ObservePgOpen, openSession } from './open-session';
import { createPgClientSession } from './pg-client-session';
import { connectPoolAsync, type PinnedQuery } from './pool-adapter';
import { withReadLanes } from './read-lanes';

type PgClientOptions = {
  readonly connectionTimeoutMillis?: number;
  readonly query_timeout?: number;
  readonly keepAlive?: boolean;
  readonly keepAliveInitialDelayMillis?: number;
  readonly application_name?: string;
  readonly pipeline?: boolean;
};

export function isLoopbackPostgresUrl(connectionString: string): boolean {
  try {
    const url = new URL(connectionString);
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
      return false;
    }
    return (
      url.hostname === '127.0.0.1' ||
      url.hostname === 'localhost' ||
      url.hostname === '::1' ||
      url.hostname === '0.0.0.0'
    );
  } catch {
    return false;
  }
}

export type OpenPgClientArgs = {
  readonly connectionString: string;
  readonly dbScope: PostgresDbScope;
  readonly ensureSchema?: boolean;
  readonly skipDefaultPublicPin?: boolean;
  readonly clientOptions?: PgClientOptions;
  readonly observeOpen?: ObservePgOpen;
};

export type OpenPgClientResult = {
  readonly client: Client;
  readonly sqlClient: PostgresSqlClient;
};

export async function openPgClient(args: OpenPgClientArgs) {
  const skipPin =
    args.skipDefaultPublicPin === true && args.dbScope.schema === 'public';
  const pinSearchPathEachQuery =
    !skipPin && postgresRejectsStartupSearchPathOption(args.connectionString);
  const pipeline =
    !pinSearchPathEachQuery && args.clientOptions?.pipeline === true;
  const driver = new PgClient({
    connectionString: sanitizePostgresUrlForNodePg(args.connectionString),
    ...args.clientOptions,
    pipeline,
  });
  const client = createPgClientSession(driver, (config) =>
    driver.query(config)
  );
  await openSession({
    connect: () => client.connect(),
    close: () => client.end(),
    ...(args.observeOpen === undefined ? {} : { observe: args.observeOpen }),
    initialize: async () => {
      if (args.ensureSchema === true && args.dbScope.schema !== 'public') {
        await client.query(
          `CREATE SCHEMA IF NOT EXISTS ${quotePgIdent(args.dbScope.schema)}`
        );
      }
      if (!skipPin) {
        await pinAndVerifyPgSessionSchema(
          client,
          args.dbScope,
          args.connectionString
        );
      }
    },
  });
  return {
    client,
    sqlClient: new SqlClientImplPgClient(
      client,
      args.dbScope,
      pinSearchPathEachQuery
    ),
  };
}

export type PgConnectionRole = 'primary' | 'read-lane';

type OpenPgConnection = (role: PgConnectionRole) => Promise<OpenPgClientResult>;

const MAX_READ_LANES = 256;

function openLanesAhead(open: OpenPgConnection, count: number) {
  assert.nonNegativeInteger(
    count,
    'read lane count must be a non-negative integer'
  );
  assert.inRange(count, 0, MAX_READ_LANES, 'read lane count exceeds bound');
  return Array.from({ length: count }, () => {
    const lane = open('read-lane');
    lane.catch(() => undefined);
    return lane;
  });
}

async function closeLanes(
  lanes: readonly Promise<OpenPgClientResult>[]
): Promise<void> {
  await Promise.allSettled(
    lanes.map(async (lane) => (await lane).sqlClient.disconnect())
  );
}

function withDisconnectCleanup(
  client: PostgresSqlClient,
  cleanup: () => Promise<void>
): PostgresSqlClient {
  return {
    dbScope: client.dbScope,
    connect: () => client.connect(),
    disconnect: async () => {
      try {
        await client.disconnect();
      } finally {
        await cleanup();
      }
    },
    query: (query) => client.query(query),
    run: (query) => client.run(query),
    prepare: (query) => client.prepare(query),
    transaction: (fn, mode) => client.transaction(fn, mode),
  };
}

async function openHedgedClient(args: {
  readonly open: OpenPgConnection;
  readonly connections: number;
  readonly expectedReads: number;
  readonly hedgeOpenAfterMs: number;
  readonly timers: HedgedOpenTimers;
}): Promise<OpenPgClientResult> {
  const hedged = await openHedgedPool({
    open: args.open,
    connections: Math.max(1, args.connections),
    expectedReads: args.expectedReads,
    hedgeAfterMs: args.hedgeOpenAfterMs,
    timers: args.timers,
  });
  if (args.connections <= 1) {
    return {
      client: hedged.primary.client,
      sqlClient: withDisconnectCleanup(
        hedged.primary.sqlClient,
        hedged.cleanup
      ),
    };
  }
  return {
    client: hedged.primary.client,
    sqlClient: withReadLanes({
      primary: hedged.primary.sqlClient,
      openLane: async () => (await args.open('read-lane')).sqlClient,
      openingLanes: hedged.openingLanes,
      connections: args.connections,
      onDisconnect: hedged.cleanup,
    }),
  };
}

export async function openPgClientWithReadLanes(
  args: OpenPgClientArgs & {
    readonly connections: number;
    readonly expectedReads?: number;
    readonly hedgeOpenAfterMs?: number;
    readonly timers?: HedgedOpenTimers;
    readonly observeConnection?: (
      open: () => Promise<OpenPgClientResult>,
      role: PgConnectionRole
    ) => Promise<OpenPgClientResult>;
  }
): Promise<OpenPgClientResult> {
  const open: OpenPgConnection = (role) => {
    const connect = () => openPgClient(args);
    return args.observeConnection?.(connect, role) ?? connect();
  };
  if (args.hedgeOpenAfterMs !== undefined && args.timers !== undefined) {
    return openHedgedClient({
      open,
      connections: args.connections,
      expectedReads: args.expectedReads ?? 0,
      hedgeOpenAfterMs: args.hedgeOpenAfterMs,
      timers: args.timers,
    });
  }
  if (args.connections <= 1) return open('primary');
  const ahead = openLanesAhead(
    open,
    Math.min(args.expectedReads ?? 0, args.connections - 1)
  );
  const primary = await open('primary').catch(async (error: unknown) => {
    await closeLanes(ahead);
    throw error;
  });
  return {
    client: primary.client,
    sqlClient: withReadLanes({
      primary: primary.sqlClient,
      openLane: async () => (await open('read-lane')).sqlClient,
      openingLanes: ahead.map(async (lane) => (await lane).sqlClient),
      connections: args.connections,
    }),
  };
}

export function adaptPgClientAsPool(
  client: Client,
  dbScope: PostgresDbScope,
  connectionString: string,
  options?: { readonly skipDefaultPublicPin?: boolean }
): Pool {
  const skipPin =
    options?.skipDefaultPublicPin === true && dbScope.schema === 'public';
  const pinSearchPathEachQuery =
    !skipPin && postgresRejectsStartupSearchPathOption(connectionString);
  const execQuery: PgExecutor['query'] = client.query.bind(client);
  const runPinnedQuery: PinnedQuery = (text, values) =>
    pgRawQueryWithSearchPathPin({
      queryable: { query: execQuery },
      execQuery,
      dbScope,
      pinSearchPathEachQuery,
      text,
      ...(values !== undefined && values.length > 0 ? { values } : {}),
    });
  const gate = pgSessionGate(client);
  let ended = false;
  function checkOpen() {
    if (ended) throw new Error('Postgres pool closed');
    gate.assertOpen();
  }
  const execute: PinnedQuery = (text, values) => {
    checkOpen();
    const run = () => runPinnedQuery(text, values);
    return pinSearchPathEachQuery ? gate.exclusive(run) : gate.query(run);
  };
  const checkoutClient = async (): Promise<PoolClient> => {
    checkOpen();
    if (pinSearchPathEachQuery)
      return leasePgQuery(execute, (reason) => gate.discard(reason));
    const release = await gate.acquire();
    return leasePgQuery(execQuery, release);
  };
  const adapter = {
    connect: connectPoolAsync(checkoutClient),
    query: adaptPgQuery(execute),
    end: async () => {
      if (ended) return;
      ended = true;
      await endPgClient(client);
    },
    on: () => adapter,
    totalCount: 1,
    idleCount: 0,
    waitingCount: 0,
  };
  return adapter;
}

async function endPgClient(client: Client): Promise<void> {
  try {
    await pgSessionGate(client).close();
  } catch (error: unknown) {
    throw new Error('Postgres pool failed to close its client', {
      cause: error,
    });
  }
}

const DEFAULT_POOL_CONNECTION_TIMEOUT_MS = 10_000;

export type CreatePgPoolArgs = {
  readonly connectionString: string;
  readonly dbScope: PostgresDbScope;
  readonly max?: number;
  readonly connectionTimeoutMillis?: number;
  readonly query_timeout?: number;
};

export type CreatePgPoolResult = {
  readonly pool: Pool;
  readonly sqlClient: PostgresSqlClient;
};

export function createPgPool(args: CreatePgPoolArgs): CreatePgPoolResult {
  if (args.connectionTimeoutMillis !== undefined) {
    assert.positiveInteger(
      args.connectionTimeoutMillis,
      'Postgres pool connectionTimeoutMillis must be a positive integer'
    );
  }
  if (args.query_timeout !== undefined) {
    assert.positiveInteger(
      args.query_timeout,
      'Postgres pool query_timeout must be a positive integer'
    );
  }
  const pinSearchPathEachQuery = postgresRejectsStartupSearchPathOption(
    args.connectionString
  );
  let connectionString = sanitizePostgresUrlForNodePg(args.connectionString);
  if (!pinSearchPathEachQuery) {
    connectionString = withPostgresSearchPathOption(
      connectionString,
      args.dbScope
    );
  }
  const pool = new PgPool({
    connectionString,
    max: args.max ?? 1,
    connectionTimeoutMillis:
      args.connectionTimeoutMillis ?? DEFAULT_POOL_CONNECTION_TIMEOUT_MS,
    ...(args.query_timeout === undefined
      ? {}
      : { query_timeout: args.query_timeout }),
    onConnect: (client) => {
      void setPgSessionSchema(client, args.dbScope);
    },
  });
  return {
    pool,
    sqlClient: new SqlClientImplPg(pool, args.dbScope, pinSearchPathEachQuery),
  };
}
