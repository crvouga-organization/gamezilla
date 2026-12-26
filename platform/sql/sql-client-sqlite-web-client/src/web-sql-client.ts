import {
  transactionProgramPreparers,
  transactionPrograms,
} from '@platform/sql-client-shared/statements';
// @io-wall-ok random

import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { webTabChannels } from '@platform/browser-client/web-tab-channels';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type { TabChannel } from '@platform/browser-shared/tab-channels';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import {
  attachPipelinedCommit,
  attachQueryProjector,
  type PreparedStatement,
  type RunResult,
  type SqlClient,
  type SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import type {
  CreateOwnerRuntimeArgs,
  TransportOwnerRuntimeFactory,
} from '@platform/sql-client-sqlite-web-client/owner-runtime';
import { createOwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { createSharedWorkerTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import type { DbChangedNotify } from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  createRpcIdFactory,
  serializeSql,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type { SqlOwner } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import type { Sql, Value } from '@platform/sql-shared/sql';
import {
  type ConnectionGate,
  createConnectionGate,
  type PreparedCache,
  yieldWhileHidden,
} from './connection-gate';
import { createLeaderTransport } from './db-host-leader';
import {
  canUseSharedWorker,
  DEFAULT_DB_HOST_SHARED_WORKER_URL,
} from './warm-web-sql-client';

export { warmWebSqlClient } from './warm-web-sql-client';

export type WebSqlClientOptions = {
  readonly timers: Timers;
  readonly wipeChannel: string;
  readonly page?: PageLifecycle;
  readonly logger: Logger;
  readonly sharedWorkerUrl?: string;
  readonly forceLeaderElection?: boolean;
  readonly tabId?: string;
  readonly createOwnerRuntime?: typeof createOwnerRuntime;
  readonly createOwner?: (args: { readonly dbName: string }) => SqlOwner;
  readonly migrate?: (client: SqlClient) => Promise<void>;
  readonly protocolVersion?: number;
};

export type WebSqlClient = SqlClient & {
  readonly dbName: string;
  isOwner: () => boolean;
  resetDatabase: () => Promise<void>;
  exportBytes: () => Promise<Uint8Array>;
  importBytes: (bytes: Uint8Array) => Promise<void>;
  onChanged: (listener: (notify: DbChangedNotify) => void) => () => void;
};

function buildOwnerRuntimeFactory(
  options: WebSqlClientOptions
): TransportOwnerRuntimeFactory {
  const base = options.createOwnerRuntime ?? createOwnerRuntime;
  return (args) => {
    const ownerArgs: CreateOwnerRuntimeArgs = {
      dbName: args.dbName,
      timers: args.timers,
      logger: options.logger,
      ...(options.createOwner !== undefined
        ? { createOwner: options.createOwner }
        : {}),
      ...(options.migrate !== undefined ? { migrate: options.migrate } : {}),
      ...(options.sharedWorkerUrl !== undefined
        ? { sharedWorkerUrl: options.sharedWorkerUrl }
        : {}),
    };
    return base(ownerArgs);
  };
}

function pickTransport(
  dbName: string,
  options: WebSqlClientOptions,
  onLost: (error: unknown) => void
): WebSqlTransport {
  const forceLeader = options.forceLeaderElection === true;
  const createOwnerRuntimeFn = buildOwnerRuntimeFactory(options);
  const hasSharedWorker = !forceLeader && canUseSharedWorker();
  if (hasSharedWorker) {
    try {
      return createSharedWorkerTransport({
        dbName,
        logger: options.logger,
        timers: options.timers,
        workerUrl: options.sharedWorkerUrl ?? DEFAULT_DB_HOST_SHARED_WORKER_URL,
        createOwnerRuntimeFn,
        onLost,
        ...(options.protocolVersion !== undefined
          ? { protocolVersion: options.protocolVersion }
          : {}),
      });
    } catch (error: unknown) {
      console.warn(
        '[createWebSqlClient] SharedWorker failed; falling back to leader election',
        error
      );
    }
  }
  return createLeaderTransport({
    dbName,
    timers: options.timers,
    tabId: options.tabId ?? crypto.randomUUID(),
    createOwnerRuntime: createOwnerRuntimeFn,
    onLost,
  });
}

type PrepareWipeMessage = {
  readonly type: 'prepare-wipe';
  readonly requestId: string;
};

function onPrepareWipeMessage(
  client: WebSqlClient,
  wipeChannel: TabChannel,
  data: PrepareWipeMessage
): void {
  void client.disconnect().finally(() => {
    wipeChannel.post({
      type: 'wipe-ready',
      requestId: data.requestId,
    });
  });
}

function attachWipeChannelLifecycle(
  client: WebSqlClient,
  channelName: string
): void {
  const wipeChannel = webTabChannels()?.open(channelName);
  wipeChannel?.listen((data: PrepareWipeMessage | null) => {
    if (data === null || typeof data !== 'object') return;
    if (data.type === 'prepare-wipe') {
      onPrepareWipeMessage(client, wipeChannel, data);
    }
  });
}

export function releaseOnPageHide(
  page: Pick<PageLifecycle, 'onLeave' | 'onReturn'>,
  client: Pick<WebSqlClient, 'disconnect'>,
  transport: Pick<WebSqlTransport, 'leaveOnUnload'>,
  reload: () => void
): void {
  page.onLeave(() => {
    transport.leaveOnUnload();
    void client.disconnect();
  });
  page.onReturn((isRestored) => {
    if (isRestored) reload();
  });
}

export function releaseOnFreeze(
  page: Pick<PageLifecycle, 'onFreeze' | 'onResume'>,
  client: Pick<WebSqlClient, 'disconnect'>,
  transport: Pick<WebSqlTransport, 'leaveOnUnload'>,
  reload: () => void
): void {
  let frozen = false;
  page.onFreeze(() => {
    frozen = true;
    transport.leaveOnUnload();
    void client.disconnect();
  });
  page.onResume(() => {
    if (frozen) reload();
  });
}

function attachLifecycle(
  client: WebSqlClient,
  transport: WebSqlTransport,
  { wipeChannel, page = webPageLifecycle() }: WebSqlClientOptions,
  gate: ConnectionGate
): void {
  if (typeof window !== 'undefined') {
    const reload = () => {
      window.location.reload();
    };
    releaseOnPageHide(page, client, transport, reload);
    releaseOnFreeze(page, client, transport, reload);
    yieldWhileHidden(page, (hidden) => gate.setHidden(hidden));
    attachWipeChannelLifecycle(client, wipeChannel);
  }
}

function isObjectValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRowList<T extends Record<string, unknown>>(
  value: unknown
): value is T[] {
  return Array.isArray(value) && value.every(isObjectValue);
}

function parseRows<T extends Record<string, unknown>>(
  value: unknown,
  op: string
): T[] {
  if (!isRowList<T>(value)) {
    throw new Error(`${op} returned a value that is not a row list`);
  }
  return value;
}

function isRunResult(value: unknown): value is RunResult {
  if (!isObjectValue(value)) return false;
  const { changes, lastInsertRowid } = value;
  return typeof changes === 'number' && typeof lastInsertRowid === 'number';
}

function parseRunResult(value: unknown, op: string): RunResult {
  if (!isRunResult(value)) {
    throw new Error(`${op} returned no run result`);
  }
  return value;
}

function recordOf(value: unknown): Record<string, unknown> {
  return isObjectValue(value) ? value : {};
}

function parseStmtId(value: unknown): string {
  const { stmtId } = recordOf(value);
  if (typeof stmtId === 'string') return stmtId;
  throw new Error('prepare returned no statement id');
}

function parseTxId(value: unknown): string {
  const { txId } = recordOf(value);
  if (typeof txId === 'string') return txId;
  throw new Error('beginTx returned no transaction id');
}

function parseBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  throw new Error('exportBytes returned no byte image');
}

function buildPrepared<T extends Record<string, unknown>>(args: {
  readonly transport: WebSqlTransport;
  readonly ensureConnected: () => Promise<void>;
  readonly query: Sql<T>;
  readonly cache: PreparedCache;
  readonly key: string;
}): PreparedStatement<T> {
  const { transport, ensureConnected, query, cache, key } = args;
  const ready = (async () => {
    await ensureConnected();
    const stmtId = parseStmtId(
      await transport.request('prepare', serializeSql(query))
    );
    const entry = cache.get(key);
    if (entry !== undefined) {
      cache.set(key, { ...entry, stmtId });
    }
    return stmtId;
  })();
  cache.set(key, { sql: query.sql, ready, stmtId: null });
  return {
    query: async (params?: Value[]) => {
      const stmtId = await ready;
      return parseRows<T>(
        await transport.request('stmtQuery', {
          stmtId,
          params: params ?? [],
        }),
        'stmtQuery'
      );
    },
    run: async (params?: Value[]) => {
      const stmtId = await ready;
      return parseRunResult(
        await transport.request('stmtRun', {
          stmtId,
          params: params ?? [],
        }),
        'stmtRun'
      );
    },
  };
}

function openWebTx(
  transport: WebSqlTransport,
  prepare: SqlClient['prepare'],
  txId: string,
  begin: unknown
): SqlClient {
  const tx: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: async <R extends Record<string, unknown>>(q: Sql<R>) =>
      parseRows<R>(
        await transport.request('txQuery', {
          txId,
          sql: serializeSql(q),
        }),
        'txQuery'
      ),
    run: async (q) =>
      parseRunResult(
        await transport.request('txRun', {
          txId,
          sql: serializeSql(q),
        }),
        'txRun'
      ),
    prepare,
    transaction: async (innerFn) => innerFn(tx),
  };
  if (recordOf(begin)['supportsProgram'] === true) {
    transactionPrograms.set(tx, async (program) => {
      const result = await transport.request('txProgram', { txId, program });
      return result === null ? null : recordOf(result);
    });
  }
  if (recordOf(begin)['supportsRunBatch'] === true) {
    tx.runBatch = async (statements) => {
      await transport.request('txRunBatch', {
        txId,
        statements: statements.map(serializeSql),
      });
    };
  }
  return tx;
}

function armPipelinedCommit(
  transport: WebSqlTransport,
  tx: SqlClient,
  txId: string
): () => Promise<unknown> | undefined {
  let commitPromise: Promise<unknown> | undefined;
  attachPipelinedCommit(tx, () => {
    if (commitPromise !== undefined) return;
    const pending = transport.request('commitTx', { txId });
    commitPromise = pending;
    void pending.catch(() => undefined);
  });
  return () => commitPromise;
}

async function rollbackWebTx(
  transport: WebSqlTransport,
  txId: string,
  commitPromise: Promise<unknown> | undefined,
  logger: Logger
): Promise<void> {
  if (commitPromise !== undefined) {
    await commitPromise.catch(() => undefined);
    return;
  }
  await transport
    .request('rollbackTx', { txId })
    .catch((rollbackError: unknown) => {
      logger.warn('rollback after a failed transaction failed', {
        txId,
        error: rollbackError,
      });
    });
}

async function runTransaction<T>(args: {
  readonly gate: ConnectionGate;
  readonly transport: WebSqlTransport;
  readonly prepare: SqlClient['prepare'];
  readonly logger: Logger;
  readonly fn: (tx: SqlClient) => Promise<T>;
  readonly mode?: SqlTransactionMode | undefined;
}): Promise<T> {
  const { gate, transport, prepare, fn, logger, mode } = args;
  return gate.use(async () => {
    const beginPayload =
      mode === 'foreground-local-write'
        ? { priority: 'foreground' as const }
        : mode === 'read-only-snapshot'
          ? { priority: 'read' as const }
          : {};
    const begin = await transport.request('beginTx', beginPayload);
    const txId = parseTxId(begin);
    const tx = openWebTx(transport, prepare, txId, begin);
    const scheduledCommit = armPipelinedCommit(transport, tx, txId);
    try {
      const result = await fn(tx);
      await (scheduledCommit() ?? transport.request('commitTx', { txId }));
      return result;
    } catch (error: unknown) {
      await rollbackWebTx(transport, txId, scheduledCommit(), logger);
      throw error;
    }
  });
}

type DatabaseFileOps = Pick<
  WebSqlClient,
  'resetDatabase' | 'exportBytes' | 'importBytes'
>;

function createDatabaseFileOps(
  transport: WebSqlTransport,
  gate: ConnectionGate
): DatabaseFileOps {
  return {
    resetDatabase: async () => {
      await gate.forgetConnection();
      await gate.use(() => transport.request('resetDatabase', {}));
    },
    exportBytes: () =>
      gate.use(async () =>
        parseBytes(await transport.request('exportBytes', {}))
      ),
    importBytes: async (bytes: Uint8Array) => {
      await gate.use(() => transport.request('importBytes', { bytes }));
    },
  };
}

function createChangeFeed(dbName: string, transport: WebSqlTransport) {
  const listeners = new Set<(notify: DbChangedNotify) => void>();
  return {
    notifyReturned: (): void => {
      for (const listener of listeners)
        listener({ type: 'db-changed', dbName });
    },
    onChanged: (listener: (notify: DbChangedNotify) => void) => {
      listeners.add(listener);
      const unsubscribe = transport.onChanged(listener);
      return () => {
        listeners.delete(listener);
        unsubscribe();
      };
    },
  };
}

function attachWebProjections(
  client: WebSqlClient,
  transport: WebSqlTransport,
  gate: ConnectionGate
): void {
  attachQueryProjector(client, {
    version: () => crypto.randomUUID(),
    read: (query) =>
      query.projection.kind === 'forget'
        ? transport.request('query', query)
        : gate.use(() => transport.request('query', query)),
  });
}

export function createWebSqlClient(
  dbName: string,
  options: WebSqlClientOptions
): WebSqlClient {
  const transport = pickTransport(dbName, options, (error) =>
    gate.loseConnection(error)
  );
  const prepared: PreparedCache = new Map();
  const changes = createChangeFeed(dbName, transport);
  const gate = createConnectionGate({
    transport,
    prepared,
    logger: options.logger,
    timers: options.timers,
    onReturned: changes.notifyReturned,
  });
  const nextPreparedKey = createRpcIdFactory('prep');
  const client: WebSqlClient = {
    dbName,
    isOwner: () => transport.isOwner(),
    onChanged: changes.onChanged,
    ...createDatabaseFileOps(transport, gate),
    connect: () => gate.use(() => Promise.resolve()),
    disconnect: () => gate.disconnect(),
    query: <T extends Record<string, unknown>>(query: Sql<T>) =>
      gate.use(async () =>
        parseRows<T>(
          await transport.request('query', serializeSql(query)),
          'query'
        )
      ),
    run: (query: Sql<unknown>) =>
      gate.use(async () =>
        parseRunResult(
          await transport.request('run', serializeSql(query)),
          'run'
        )
      ),
    prepare: <T extends Record<string, unknown>>(query: Sql<T>) =>
      buildPrepared({
        transport,
        ensureConnected: () => gate.ensureConnected(),
        query,
        cache: prepared,
        key: nextPreparedKey(),
      }),
    transaction: (fn, mode) =>
      runTransaction({
        gate,
        transport,
        prepare: client.prepare,
        logger: options.logger,
        fn,
        mode,
      }),
  };
  attachWebProjections(client, transport, gate);
  transactionProgramPreparers.set(client, async (program) => {
    await gate.use(() => transport.request('prepareProgram', { program }));
  });
  attachLifecycle(client, transport, options, gate);
  return client;
}
