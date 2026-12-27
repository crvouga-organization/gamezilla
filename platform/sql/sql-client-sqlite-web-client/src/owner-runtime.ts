// @io-wall-ok random
import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type {
  PreparedStatement,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { applySqliteSessionPragmas } from '@platform/sql-client-sqlite-shared/connection-pragmas';
import type {
  ActiveTx,
  OwnerHandlerDeps,
} from '@platform/sql-client-sqlite-web-shared/owner-handlers';
import { handleOwnerRequest } from '@platform/sql-client-sqlite-web-shared/owner-handlers';
import { createOwnerQueue } from '@platform/sql-client-sqlite-web-shared/owner-queue';
import type {
  DbChangedNotify,
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  createRpcIdFactory,
  leaderLostError,
  RPC_ERROR_TX_ABORTED,
  RPC_ERROR_TX_TIMEOUT,
  TX_IDLE_TIMEOUT_MS,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type { SqlOwner } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import { sqlFromWire } from '@platform/sql-client-sqlite-web-shared/sql-wire';
import { directWorkerSqlClient } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-client';
import { createSqliteWorkerSqlOwner } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import { createOriginHold } from './owner-origin-hold';
import { openSqlOwnerWithRecovery } from './recover-in-process';
import { spawnSqliteWorker } from './spawn-sqlite-worker';

export type OwnerRuntime = {
  readonly dbName: string;
  open: () => Promise<void>;
  close: () => Promise<void>;
  release: () => void;
  getClient: () => SqlClient;
  handleRequest: (request: RpcRequest) => Promise<RpcResponse>;
  onChanged: (listener: (notify: DbChangedNotify) => void) => () => void;
  resetDatabase: () => Promise<void>;
  hasActiveTx: () => boolean;
};

export type CreateOwnerRuntimeArgs = {
  readonly dbName: string;
  readonly timers: Timers;
  readonly logger: Logger;
  readonly createOwner?: (args: { readonly dbName: string }) => SqlOwner;
  readonly migrate?: (client: SqlClient) => Promise<void>;
  readonly sqliteWorkerUrl?: string;
};

export type TransportOwnerRuntimeFactory = (args: {
  readonly dbName: string;
  readonly timers: Timers;
}) => OwnerRuntime;

function txError(code: string, message: string): Error {
  return Object.assign(new Error(message), {
    name: code === RPC_ERROR_TX_TIMEOUT ? 'TxTimeoutError' : 'TxAbortedError',
    code,
  });
}

const ABORT_ERROR_LIMIT = 128;

function createBypassClient(owner: SqlClient): SqlClient {
  return directWorkerSqlClient(owner);
}

type ExportAsyncPort = {
  readonly exportDatabaseBytesAsync: () => Promise<Uint8Array>;
};

type ExportSyncPort = {
  readonly exportDatabaseBytes: () => Uint8Array;
};

type ImportAsyncPort = {
  readonly importDatabaseBytesAsync: (bytes: Uint8Array) => Promise<void>;
};

type ImportSyncPort = {
  readonly importDatabaseBytes: (bytes: Uint8Array) => void;
};

function hasExportAsync(
  client: SqlClient
): client is SqlClient & ExportAsyncPort {
  return (
    'exportDatabaseBytesAsync' in client &&
    typeof client.exportDatabaseBytesAsync === 'function'
  );
}

function hasExportSync(
  client: SqlClient
): client is SqlClient & ExportSyncPort {
  return (
    'exportDatabaseBytes' in client &&
    typeof client.exportDatabaseBytes === 'function'
  );
}

function hasImportAsync(
  client: SqlClient
): client is SqlClient & ImportAsyncPort {
  return (
    'importDatabaseBytesAsync' in client &&
    typeof client.importDatabaseBytesAsync === 'function'
  );
}

function hasImportSync(
  client: SqlClient
): client is SqlClient & ImportSyncPort {
  return (
    'importDatabaseBytes' in client &&
    typeof client.importDatabaseBytes === 'function'
  );
}

function exportClientBytes(client: SqlClient): Promise<Uint8Array> {
  if (hasExportAsync(client)) return client.exportDatabaseBytesAsync();
  if (hasExportSync(client))
    return Promise.resolve(client.exportDatabaseBytes());
  throw new Error('exportBytes is not supported by this SqlOwner');
}

function importClientBytes(
  client: SqlClient,
  bytes: Uint8Array
): Promise<void> {
  if (hasImportAsync(client)) return client.importDatabaseBytesAsync(bytes);
  if (hasImportSync(client)) {
    client.importDatabaseBytes(bytes);
    return Promise.resolve();
  }
  throw new Error('importBytes is not supported by this SqlOwner');
}

class OwnerRuntimeImpl implements OwnerRuntime {
  readonly dbName: string;
  private readonly timers: Timers;
  private readonly logger: Logger;
  private readonly owner: SqlOwner;
  private readonly migrate: ((client: SqlClient) => Promise<void>) | undefined;
  private client: SqlClient | null = null;
  private openPromise: Promise<void> | null = null;
  private openController: AbortController | null = null;
  private readonly stmts = new Map<
    string,
    PreparedStatement<Record<string, unknown>>
  >();
  private readonly ownerId = crypto.randomUUID();
  private readonly nextStmtId = createRpcIdFactory(`stmt_${this.ownerId}`);
  private readonly nextTxId = createRpcIdFactory(`tx_${this.ownerId}`);
  private readonly changeListeners = new Set<
    (notify: DbChangedNotify) => void
  >();
  private readonly runExclusive = createOwnerQueue();
  private activeTx: ActiveTx | null = null;
  private txGate: Promise<void> | null = null;
  private foregroundTxWaiting = 0;
  private foregroundTxIdle: PromiseWithResolvers<void> | null = null;
  private readonly abortErrors = new Map<string, Error>();
  private readonly originHold = createOriginHold();
  private closed = false;

  constructor(args: CreateOwnerRuntimeArgs) {
    assert.nonEmptyString(
      args.dbName,
      'owner runtime dbName must be non-empty'
    );
    this.dbName = args.dbName;
    this.timers = args.timers;
    this.logger = args.logger;
    this.migrate = args.migrate;
    this.owner =
      args.createOwner?.({ dbName: args.dbName }) ??
      createSqliteWorkerSqlOwner({
        dbName: args.dbName,
        timers: args.timers,
        spawnWorker: (dbName) =>
          spawnSqliteWorker(dbName, args.sqliteWorkerUrl),
        logger: args.logger,
      });
  }

  private emitChanged(txId?: string, origin?: string): void {
    const notify: DbChangedNotify = {
      type: 'db-changed',
      dbName: this.dbName,
      ...(txId !== undefined ? { txId } : {}),
      ...(origin !== undefined ? { origin } : {}),
    };
    for (const listener of this.changeListeners) listener(notify);
  }

  private rememberAbort(txId: string, error: Error): void {
    assert.nonEmptyString(
      txId,
      'aborted transaction id must be non-empty'
    );
    assert.instanceOf(error, Error, 'remembered abort reason must be an Error');
    if (
      this.abortErrors.size >= ABORT_ERROR_LIMIT &&
      !this.abortErrors.has(txId)
    ) {
      const oldest = this.abortErrors.keys().next().value;
      if (oldest !== undefined) this.abortErrors.delete(oldest);
    }
    this.abortErrors.set(txId, error);
  }

  private touchTxIdle(tx: ActiveTx): void {
    if (tx.idleTimerId !== null) this.timers.clearTimeout(tx.idleTimerId);
    tx.idleTimerId = this.timers.setTimeout(() => {
      void this.abortActiveTx(
        txError(
          RPC_ERROR_TX_TIMEOUT,
          `Transaction ${tx.txId} idle for ${TX_IDLE_TIMEOUT_MS}ms; rolled back`
        )
      );
    }, TX_IDLE_TIMEOUT_MS);
  }

  private async abortActiveTx(error: Error): Promise<void> {
    assert.instanceOf(error, Error, 'abortActiveTx requires an Error reason');
    const tx = this.activeTx;
    if (tx === null) return;
    if (tx.idleTimerId !== null) {
      this.timers.clearTimeout(tx.idleTimerId);
      tx.idleTimerId = null;
    }
    this.activeTx = null;
    this.rememberAbort(tx.txId, error);
    if (
      tx.origin !== undefined &&
      'code' in error &&
      error.code === 'E_TX_PREEMPTED'
    )
      this.originHold.hold(tx.origin);
    try {
      await tx.client.run(sqlFromWire({ sql: 'ROLLBACK', values: [] }));
    } catch (rollbackError: unknown) {
      this.logger.warn('rollback of aborted transaction failed', {
        dbName: this.dbName,
        txId: tx.txId,
        error: rollbackError,
      });
    }
    if (tx.begin !== undefined) {
      await tx.begin.catch(() => undefined);
    }
    tx.rejectGate(error);
    this.txGate = null;
  }

  private async openOwnerClient(signal: AbortSignal): Promise<SqlClient> {
    return openSqlOwnerWithRecovery({
      dbName: this.dbName,
      owner: this.owner,
      timers: this.timers,
      logger: this.logger,
      signal,
      migrate: async (client) => {
        await applySqliteSessionPragmas(client);
        await this.migrate?.(client);
      },
    });
  }

  private async ensureOpen(): Promise<SqlClient> {
    assert.nonEmptyString(
      this.dbName,
      'owner runtime dbName must be non-empty before opening'
    );
    if (this.closed) throw leaderLostError('Database owner closed');
    if (this.client !== null) return this.client;
    if (this.openPromise === null) {
      const controller = new AbortController();
      this.openController = controller;
      this.openPromise = (async () => {
        try {
          const client = await this.openOwnerClient(controller.signal);
          controller.signal.throwIfAborted();
          this.client = client;
        } catch (error: unknown) {
          if (this.openController === controller) this.openPromise = null;
          throw error;
        }
      })();
    }
    await this.openPromise;
    if (this.client === null) {
      throw new Error(`Failed to open owner runtime for "${this.dbName}"`);
    }
    return this.client;
  }

  private deps(): OwnerHandlerDeps {
    assert.nonEmptyString(
      this.dbName,
      'owner runtime dbName must be non-empty'
    );
    return {
      timers: this.timers,
      runExclusive: this.runExclusive,
      ensureOpen: () => this.ensureOpen(),
      emitChanged: (txId, origin) => this.emitChanged(txId, origin),
      stmts: this.stmts,
      nextStmtId: this.nextStmtId,
      nextTxId: this.nextTxId,
      touchTxIdle: (tx) => this.touchTxIdle(tx),
      createBypassClient,
      resetDatabase: (origin) => this.resetDatabase(origin),
      exportBytes: () => this.exportBytes(),
      importBytes: (bytes) => this.importBytes(bytes),
      abortActiveTx: (error) => this.abortActiveTx(error),
      getForegroundTxWaiting: () => this.foregroundTxWaiting,
      beginForegroundTxWait: () => {
        assert.nonNegativeInteger(
          this.foregroundTxWaiting,
          'foreground transaction wait count must be a non-negative integer'
        );
        this.foregroundTxWaiting += 1;
      },
      endForegroundTxWait: () => {
        this.foregroundTxWaiting -= 1;
        assert.nonNegativeInteger(
          this.foregroundTxWaiting,
          'foreground transaction wait count must not underflow'
        );
        if (this.foregroundTxWaiting === 0 && this.foregroundTxIdle !== null) {
          const idle = this.foregroundTxIdle;
          this.foregroundTxIdle = null;
          idle.resolve();
        }
      },
      waitForForegroundTxIdle: () => {
        if (this.foregroundTxWaiting === 0) return Promise.resolve();
        this.foregroundTxIdle ??= Promise.withResolvers<void>();
        return this.foregroundTxIdle.promise;
      },
      getAbortError: (txId) => this.abortErrors.get(txId) ?? null,
      waitForHeldOrigin: (request) => this.originHold.wait(request),
      releaseHeldOrigin: (origin) => this.originHold.release(origin),
      getActiveTx: () => this.activeTx,
      setActiveTx: (tx) => {
        this.activeTx = tx;
      },
      getTxGate: () => this.txGate,
      setTxGate: (gate) => {
        this.txGate = gate;
      },
    };
  }

  open(): Promise<void> {
    assert.nonEmptyString(
      this.dbName,
      'owner runtime dbName must be non-empty before opening'
    );
    this.closed = false;
    return this.ensureOpen().then(() => undefined);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.openController?.abort(new Error('SQLite owner closed'));
    this.openController = null;
    if (this.activeTx !== null) {
      await this.abortActiveTx(
        txError(RPC_ERROR_TX_ABORTED, 'Transaction aborted: owner closing')
      );
    }
    this.stmts.clear();
    this.client = null;
    this.openPromise = null;
    assert.ok(
      this.client === null && this.activeTx === null && this.stmts.size === 0,
      'close must clear client, active transaction, and prepared statements'
    );
    await this.owner.close();
  }

  release(): void {
    this.closed = true;
    this.openController?.abort(new Error('SQLite owner released'));
    this.openController = null;
    const tx = this.activeTx;
    if (tx !== null) {
      if (tx.idleTimerId !== null) this.timers.clearTimeout(tx.idleTimerId);
      this.activeTx = null;
      this.txGate = null;
      tx.rejectGate(
        txError(RPC_ERROR_TX_ABORTED, 'Transaction aborted: owner released')
      );
    }
    this.stmts.clear();
    this.client = null;
    this.openPromise = null;
    assert.ok(
      this.client === null && this.activeTx === null && this.stmts.size === 0,
      'release must clear client, active transaction, and prepared statements'
    );
    this.owner.release();
  }

  getClient(): SqlClient {
    if (this.client === null) {
      throw new Error(`Owner runtime for "${this.dbName}" is not open`);
    }
    return this.client;
  }

  handleRequest(request: RpcRequest): Promise<RpcResponse> {
    return handleOwnerRequest(this.deps(), request);
  }

  onChanged(listener: (notify: DbChangedNotify) => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  async resetDatabase(origin?: string): Promise<void> {
    if (this.activeTx !== null) {
      await this.abortActiveTx(
        txError(RPC_ERROR_TX_ABORTED, 'Transaction aborted by resetDatabase')
      );
    }
    this.originHold.releaseAll();
    await this.runExclusive(async () => {
      await this.openPromise?.catch(() => undefined);
      if (this.closed) throw leaderLostError('Database owner closed');
      this.stmts.clear();
      this.client = null;
      this.openPromise = null;
      assert.ok(
        this.client === null && this.activeTx === null && this.stmts.size === 0,
        'resetDatabase must clear client, active transaction, and statements'
      );
      await this.owner.close();
      if (this.closed) throw leaderLostError('Database owner closed');
      await this.owner.resetStore();
      if (this.closed) throw leaderLostError('Database owner closed');
      await this.ensureOpen();
      this.emitChanged(undefined, origin);
    });
  }

  async exportBytes(): Promise<Uint8Array> {
    const client = await this.ensureOpen();
    return exportClientBytes(client);
  }

  async importBytes(bytes: Uint8Array): Promise<void> {
    if (this.activeTx !== null) {
      await this.abortActiveTx(
        txError(RPC_ERROR_TX_ABORTED, 'Transaction aborted by importBytes')
      );
    }
    this.stmts.clear();
    const client = await this.ensureOpen();
    await importClientBytes(client, bytes);
    await applySqliteSessionPragmas(client);
    await this.migrate?.(client);
  }

  hasActiveTx(): boolean {
    return this.activeTx !== null;
  }
}

export function createOwnerRuntime(args: CreateOwnerRuntimeArgs): OwnerRuntime {
  return new OwnerRuntimeImpl(args);
}
