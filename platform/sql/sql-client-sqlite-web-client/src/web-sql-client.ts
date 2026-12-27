import { transactionProgramPreparers } from '@platform/sql-client-shared/statements';
// @io-wall-ok random

import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { webTabChannels } from '@platform/browser-client/web-tab-channels';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import {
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
import { runWebSqlTransaction } from './web-sql-transaction';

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

function attachWipeChannelLifecycle(
  client: WebSqlClient,
  channelName: string
): void {
  const wipeChannel = webTabChannels()?.open(channelName);
  wipeChannel?.listen((data: PrepareWipeMessage | null) => {
    if (
      data !== null &&
      typeof data === 'object' &&
      data.type === 'prepare-wipe'
    ) {
      void client.disconnect().finally(() => {
        wipeChannel.post({ type: 'wipe-ready', requestId: data.requestId });
      });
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
  if (!isRowList<T>(value))
    throw new Error(`${op} returned a value that is not a row list`);
  return value;
}

function isRunResult(value: unknown): value is RunResult {
  if (!isObjectValue(value)) return false;
  return (
    typeof value['changes'] === 'number' &&
    typeof value['lastInsertRowid'] === 'number'
  );
}

function parseRunResult(value: unknown, op: string): RunResult {
  if (!isRunResult(value)) throw new Error(`${op} returned no run result`);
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

function parseBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  throw new Error('exportBytes returned no byte image');
}

function createBackgroundWriteChain(): <T>(fn: () => Promise<T>) => Promise<T> {
  let tail = Promise.resolve();
  let pending = 0;
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = pending === 0 ? fn() : tail.then(fn, fn);
    pending += 1;
    tail = run.then(
      () => {
        pending -= 1;
      },
      () => {
        pending -= 1;
      }
    );
    return run;
  };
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
  transactionProgramPreparers.set(client, async (program) => {
    await gate.use(() => transport.request('prepareProgram', { program }));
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
  const enqueueBackgroundWrite = createBackgroundWriteChain();
  const client: WebSqlClient = {
    dbName,
    isOwner: () => transport.isOwner(),
    onChanged: changes.onChanged,
    ...createDatabaseFileOps(transport, gate),
    ...createSqlClientOps({
      gate,
      transport,
      prepared,
      nextPreparedKey,
      enqueueBackgroundWrite,
      logger: options.logger,
    }),
  };
  attachWebProjections(client, transport, gate);
  attachLifecycle(client, transport, options, gate);
  return client;
}

function createSqlClientOps(args: {
  readonly gate: ConnectionGate;
  readonly transport: WebSqlTransport;
  readonly prepared: PreparedCache;
  readonly nextPreparedKey: () => string;
  readonly enqueueBackgroundWrite: <T>(fn: () => Promise<T>) => Promise<T>;
  readonly logger: Logger;
}): Pick<
  WebSqlClient,
  'connect' | 'disconnect' | 'query' | 'run' | 'prepare' | 'transaction'
> {
  const { gate, transport, prepared, nextPreparedKey, enqueueBackgroundWrite } =
    args;
  const ops = {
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
    transaction: <T>(
      fn: (tx: SqlClient) => Promise<T>,
      mode?: SqlTransactionMode
    ) => {
      const run = () =>
        runWebSqlTransaction({
          gate,
          transport,
          prepare: ops.prepare,
          logger: args.logger,
          fn,
          mode,
        });
      return mode === 'foreground-local-write'
        ? run()
        : enqueueBackgroundWrite(run);
    },
  };
  return ops;
}
