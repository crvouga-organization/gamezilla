// @api-wall-ok

import type { Timers } from '@platform/clock-shared/types';
import { beginSyncMeasurement } from '@platform/observability-shared/metric-contract';
import { observeSync } from '@platform/observability-shared/span';
import {
  adaptPgClientAsPool,
  type OpenPgClientResult,
  openPgClientWithReadLanes,
} from '@platform/sql-client-postgres-server/connect';
import type {
  PostgresSqlClient,
  SqlClient,
  SqlTransactionMode,
  SqlTx,
} from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql, type Value } from '@platform/sql-shared/sql';
import type { RequestDb } from '@product/app-root-shared/open-request-db';
import { WORKER_PG_CLIENT_OPTIONS } from './open-readiness-db-postgres';

type StorageWork = SqlTx & Pick<SqlClient, 'prepare'>;
type StorageJudge = ReturnType<typeof storageJudge>;

function storageJudge(onStatement?: () => void) {
  const begin = () => beginSyncMeasurement('database');
  const answer = async <T>(work: () => Promise<T>): Promise<T> => {
    onStatement?.();
    const finish = begin();
    try {
      const result = await work();
      finish(true);
      return result;
    } catch (error) {
      finish(false);
      throw error;
    }
  };
  return { begin, answer };
}

function judgedStatements(client: StorageWork, judge: StorageJudge) {
  return {
    query: <T extends Record<string, unknown>>(query: Sql<T>) =>
      judge.answer(() => client.query(query)),
    run: (query: Sql<unknown>) => judge.answer(() => client.run(query)),
    prepare: <T extends Record<string, unknown>>(query: Sql<T>) => {
      const statement = client.prepare(query);
      return {
        query: (params?: Value[]) =>
          judge.answer(() => statement.query(params)),
        run: (params?: Value[]) => judge.answer(() => statement.run(params)),
      };
    },
  };
}

function judgedSession(tx: SqlClient, judge: StorageJudge): SqlClient {
  const session: SqlClient = propagateRequestMeta(tx, {
    ...judgedStatements(tx, judge),
    connect: () => tx.connect(),
    disconnect: () => tx.disconnect(),
    transaction: <T>(
      fn: (inner: SqlClient) => Promise<T>,
      mode?: SqlTransactionMode
    ) => tx.transaction(() => fn(session), mode),
  });
  return session;
}

async function judgedTransaction<T>(
  client: SqlClient,
  judge: StorageJudge,
  fn: (tx: SqlClient) => Promise<T>,
  mode?: SqlTransactionMode
): Promise<T> {
  let started = false;
  let commit: ReturnType<StorageJudge['begin']> | undefined;
  try {
    const result = await client.transaction(async (tx) => {
      started = true;
      const out = await fn(judgedSession(tx, judge));
      commit = judge.begin();
      return out;
    }, mode);
    commit?.(true);
    return result;
  } catch (error) {
    commit?.(false);
    if (!started) judge.begin()(false);
    throw error;
  }
}

function judgeStorage(
  client: PostgresSqlClient,
  onStatement?: () => void
): PostgresSqlClient {
  const judge = storageJudge(onStatement);
  return {
    dbScope: client.dbScope,
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    ...judgedStatements(client, judge),
    transaction: async (fn, mode) => {
      onStatement?.();
      try {
        return await judgedTransaction(client, judge, fn, mode);
      } finally {
        onStatement?.();
      }
    },
  };
}

async function openJudgedConnection(args: {
  readonly open: () => Promise<OpenPgClientResult>;
  readonly onStatement?: (() => void) | undefined;
  readonly onRawOpened: (
    client: OpenPgClientResult['client'],
    sqlClient: SqlClient
  ) => void;
}): Promise<OpenPgClientResult> {
  const { client, sqlClient } = await args.open();
  args.onRawOpened(client, sqlClient);
  return { client, sqlClient: judgeStorage(sqlClient, args.onStatement) };
}

export async function openRequestDb(
  connectionString: string,
  dbScope: PostgresDbScope,
  options: {
    readonly now: () => number;
    readonly connections?: number;
    readonly onStatement?: () => void;
    readonly expectedReads?: number | undefined;
    readonly hedgeOpenAfterMs?: number | undefined;
    readonly timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'> | undefined;
  }
): Promise<RequestDb & { readonly ping: () => Promise<void> }> {
  const rawByClient = new WeakMap<OpenPgClientResult['client'], SqlClient>();
  const startedAt = options.now();
  let client: OpenPgClientResult['client'];
  let sqlClient: PostgresSqlClient;
  try {
    const opened = await openPgClientWithReadLanes({
      connectionString,
      dbScope,
      skipDefaultPublicPin: true,
      clientOptions: WORKER_PG_CLIENT_OPTIONS,
      observeOpen: (stage, run) => observeSync(stage, run),
      connections: options.connections ?? 1,
      ...(options.expectedReads === undefined
        ? {}
        : { expectedReads: options.expectedReads }),
      ...(options.hedgeOpenAfterMs === undefined
        ? {}
        : { hedgeOpenAfterMs: options.hedgeOpenAfterMs }),
      ...(options.timers === undefined ? {} : { timers: options.timers }),
      observeConnection: (open) =>
        openJudgedConnection({
          open,
          onStatement: options.onStatement,
          onRawOpened: (openedClient, rawSql) => {
            rawByClient.set(openedClient, rawSql);
          },
        }),
    });
    client = opened.client;
    sqlClient = opened.sqlClient;
  } catch (error) {
    beginSyncMeasurement('database', options.now() - startedAt)(false);
    throw error;
  }
  const unjudged = rawByClient.get(client);
  const ping = async () => {
    await unjudged?.query(sql<{ alive: number }>`SELECT 1 AS alive`);
  };
  await ping().catch(() => undefined);
  const pool = adaptPgClientAsPool(client, dbScope, connectionString, {
    skipDefaultPublicPin: true,
  });
  return { kind: 'postgres', sqlClient, pool, ping };
}
