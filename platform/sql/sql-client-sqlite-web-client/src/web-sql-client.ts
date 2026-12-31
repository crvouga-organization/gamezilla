import { transactionProgramPreparers } from '@platform/sql-client-shared/statements';
// @io-wall-ok random

import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { webTabChannels } from '@platform/browser-client/web-tab-channels';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import {
  attachQueryProjector,
  type RunResult,
  type SqlClient,
  type SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import {
  createWriteOrder,
  type WriteOrder,
} from '@platform/sql-client-shared/write-order';
import { writeKindOf } from '@platform/sql-client-sqlite-shared/sql-lanes';
import type {
  CreateOwnerRuntimeArgs,
  TransportOwnerRuntimeFactory,
} from '@platform/sql-client-sqlite-web-client/owner-runtime';
import { createOwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { createSharedWorkerTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import type {
  DbChangedNotify,
  SqlWire,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import { serializeSql } from '@platform/sql-client-sqlite-web-shared/rpc';
import type { SqlOwner } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import {
  type ConnectionGate,
  createConnectionGate,
  yieldWhileHidden,
} from './connection-gate';
import { createLeaderTransport } from './db-host-leader';
import {
  type AskOwner,
  type AwaitNextOwner,
  createOwnerPause,
  createOwnerReader,
  parseRows,
  parseRunResult,
} from './owner-answers';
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

function parseBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  throw new Error('exportBytes returned no byte image');
}

type DatabaseFileOps = Pick<
  WebSqlClient,
  'disconnect' | 'resetDatabase' | 'exportBytes' | 'importBytes'
>;

function pageReleased(): Error {
  return new Error('SQLite page released');
}

function createDatabaseFileOps(
  transport: WebSqlTransport,
  gate: ConnectionGate,
  { letGo }: WriteOrder
): DatabaseFileOps {
  return {
    disconnect: () => {
      letGo(pageReleased());
      return gate.disconnect();
    },
    resetDatabase: async () => {
      letGo(pageReleased());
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
  gate: ConnectionGate,
  askOwner: AskOwner
): void {
  attachQueryProjector(client, {
    version: () => crypto.randomUUID(),
    read: (query) =>
      query.projection.kind === 'forget'
        ? transport.request('query', query)
        : askOwner(() => transport.request('query', query)),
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
  const changes = createChangeFeed(dbName, transport);
  const gate = createConnectionGate({
    transport,
    logger: options.logger,
    timers: options.timers,
    onReturned: changes.notifyReturned,
  });
  const awaitNextOwner = createOwnerPause(options.timers);
  const readAgain = createOwnerReader(awaitNextOwner);
  const askOwner: AskOwner = (read) => readAgain(() => gate.use(read));
  const order = createWriteOrder();
  const client: WebSqlClient = {
    dbName,
    isOwner: () => transport.isOwner(),
    onChanged: changes.onChanged,
    ...createDatabaseFileOps(transport, gate, order),
    ...createSqlClientOps({
      gate,
      transport,
      askOwner,
      awaitNextOwner,
      inOrder: order.inOrder,
      logger: options.logger,
    }),
  };
  attachWebProjections(client, transport, gate, askOwner);
  attachLifecycle(client, transport, options, gate);
  return client;
}

function createSqlClientOps(args: {
  readonly gate: ConnectionGate;
  readonly transport: WebSqlTransport;
  readonly askOwner: AskOwner;
  readonly awaitNextOwner: AwaitNextOwner;
  readonly inOrder: WriteOrder['inOrder'];
  readonly logger: Logger;
}): Pick<
  WebSqlClient,
  'connect' | 'query' | 'run' | 'prepare' | 'transaction'
> {
  const { gate, transport, askOwner, inOrder } = args;
  const read = <T extends Record<string, unknown>>(
    statement: SqlWire
  ): Promise<T[]> =>
    askOwner(async () =>
      parseRows<T>(await transport.request('query', statement), 'query')
    );
  const save = (statement: SqlWire): Promise<RunResult> =>
    inOrder(writeKindOf(statement.sql), () =>
      gate.use(async () =>
        parseRunResult(await transport.request('run', statement), 'run')
      )
    );
  return {
    connect: () => gate.use(() => Promise.resolve()),
    query: (query) => read(serializeSql(query)),
    run: (query) => save(serializeSql(query)),
    prepare: ({ sql, values }) => ({
      query: (params) => read({ sql, values: params ?? values }),
      run: (params) => save({ sql, values: params ?? values }),
    }),
    transaction: <T>(
      fn: (tx: SqlClient) => Promise<T>,
      mode?: SqlTransactionMode
    ) =>
      inOrder(
        mode === 'foreground-local-write' ? 'urgent' : 'transaction',
        (letGo, letNextStart) =>
          runWebSqlTransaction({ ...args, fn, mode, letGo, letNextStart })
      ),
  };
}
