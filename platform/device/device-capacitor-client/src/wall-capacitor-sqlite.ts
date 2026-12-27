import { Capacitor, registerPlugin } from '@capacitor/core';
import { assert } from '@platform/assert-shared/singleton';
import {
  attachPipelinedCommit,
  type PreparedStatement,
  type RunResult,
  type SqlClient,
  type SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import type { Sql, Value } from '@platform/sql-shared/sql';
import {
  createNativeSqlQueue,
  laneOfSql,
  type NativeSqlLane,
} from './sqlite-queue';

export type EncodedSqlParam =
  | { readonly t: 'n' }
  | { readonly t: 'i'; readonly v: number }
  | { readonly t: 'd'; readonly v: number }
  | { readonly t: 's'; readonly v: string }
  | { readonly t: 'u'; readonly v: string };

export type NativeSqliteExecuteResult = {
  readonly rows?: readonly unknown[];
  readonly changes?: number;
  readonly lastInsertRowid?: number;
};

export type NativeSqlitePlugin = {
  open(options: { readonly dbName: string }): Promise<{ readonly ok: boolean }>;
  close(options: {
    readonly dbName: string;
  }): Promise<{ readonly ok: boolean }>;
  reset(options: {
    readonly dbName: string;
  }): Promise<{ readonly ok: boolean }>;
  execute(options: {
    readonly dbName: string;
    readonly sql: string;
    readonly paramsJson: string;
    readonly mode: 'query' | 'run';
  }): Promise<NativeSqliteExecuteResult>;
};

export type ResettableCapacitorSqlClient = SqlClient & {
  resetDatabase(): Promise<void>;
};

const NativeSqlite = registerPlugin<NativeSqlitePlugin>('NativeSqlite');

const BASE64_CHUNK = 0x8000;

function encodeBase64(bytes: Uint8Array): string {
  const chunks = Math.ceil(bytes.length / BASE64_CHUNK);
  let binary = '';
  for (let index = 0; index < chunks; index++) {
    const start = index * BASE64_CHUNK;
    const slice = bytes.subarray(start, start + BASE64_CHUNK);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function decodeBase64(encoded: string): Uint8Array {
  if (encoded.length === 0) return new Uint8Array(0);
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    out[index] = binary.charCodeAt(index);
  }
  return out;
}

export function encodeSqlParam(value: Value): EncodedSqlParam {
  if (value === null || value === undefined) return { t: 'n' };
  if (typeof value === 'boolean') return { t: 'i', v: value ? 1 : 0 };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { t: 'n' };
    return Number.isSafeInteger(value)
      ? { t: 'i', v: value }
      : { t: 'd', v: value };
  }
  if (typeof value === 'string') return { t: 's', v: value };
  if (value instanceof Uint8Array) return { t: 'u', v: encodeBase64(value) };
  throw new Error(`Unsupported bind() argument type: ${typeof value}`);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBlobWrapper(
  value: unknown
): value is { readonly __nativeBlob: string } {
  return (
    isPlainRecord(value) &&
    '__nativeBlob' in value &&
    typeof value['__nativeBlob'] === 'string' &&
    Object.keys(value).length === 1
  );
}

function decodeRow(raw: unknown): Record<string, unknown> {
  if (!isPlainRecord(raw)) {
    throw new Error('Native SQLite query returned a value that is not a row');
  }
  let hasBlob = false;
  for (const val of Object.values(raw)) {
    if (isBlobWrapper(val)) {
      hasBlob = true;
      break;
    }
  }
  if (!hasBlob) return raw;
  const decoded: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw)) {
    decoded[key] = isBlobWrapper(val) ? decodeBase64(val.__nativeBlob) : val;
  }
  return decoded;
}

function isRowList<T extends Record<string, unknown>>(
  rows: readonly unknown[]
): rows is T[] {
  return rows.every(isPlainRecord);
}

function parseDecodedRows<T extends Record<string, unknown>>(
  rawRows: readonly unknown[]
): T[] {
  const decoded = rawRows.map(decodeRow);
  if (!isRowList<T>(decoded)) {
    throw new Error('Native SQLite query returned a value that is not a row');
  }
  return decoded;
}

const TX_ABORT_RETRY_LIMIT = 8;
const TX_PREEMPTED = 'E_TX_PREEMPTED';

function txPreemptedError(): Error {
  const error = new Error('Transaction preempted by a foreground write');
  error.name = 'TxPreemptedError';
  return Object.assign(error, { code: TX_PREEMPTED });
}

function isRetryableTxAbort(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === TX_PREEMPTED
  );
}

class NativeSqliteClient implements ResettableCapacitorSqlClient {
  private readonly runExclusive = createNativeSqlQueue();
  private txDepth = 0;
  private activeTxLane: NativeSqlLane | undefined;
  private txPreempted: Error | null = null;
  private txAbort: PromiseWithResolvers<never> | null = null;
  private foregroundTxWaiting = 0;
  private backgroundWrites = Promise.resolve();
  private backgroundWritesPending = 0;
  private preemptRetry: PromiseWithResolvers<void> | null = null;

  private readonly txClient: SqlClient;

  constructor(
    private readonly dbName: string,
    private readonly plugin: NativeSqlitePlugin
  ) {
    assert.nonEmptyString(
      dbName,
      'NativeSqliteClient dbName must be non-empty'
    );
    assert.defined(plugin, 'NativeSqliteClient plugin must be defined');
    this.txClient = {
      connect: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
      query: <T extends Record<string, unknown>>(q: Sql<T>) => {
        this.throwIfTxPreempted();
        return this.execQuery<T>(q.sql, q.values);
      },
      run: (q: Sql<unknown>) => {
        this.throwIfTxPreempted();
        return this.execRun(q.sql, q.values);
      },
      prepare: <T extends Record<string, unknown>>(
        q: Sql<T>
      ): PreparedStatement<T> => ({
        query: (params?: Value[]) => {
          this.throwIfTxPreempted();
          return this.execQuery<T>(q.sql, params ?? q.values);
        },
        run: (params?: Value[]) => {
          this.throwIfTxPreempted();
          return this.execRun(q.sql, params ?? q.values);
        },
      }),
      transaction: <T>(fn: (nested: SqlClient) => Promise<T>) =>
        this.runNestedTransaction(fn),
    };
  }

  private async execQuery<T extends Record<string, unknown>>(
    statement: string,
    values: readonly Value[]
  ): Promise<T[]> {
    const paramsJson = JSON.stringify(values.map(encodeSqlParam));
    const result = await this.plugin.execute({
      dbName: this.dbName,
      sql: statement,
      paramsJson,
      mode: 'query',
    });
    return parseDecodedRows<T>(result.rows ?? []);
  }

  private async execRun(
    statement: string,
    values: readonly Value[]
  ): Promise<RunResult> {
    const paramsJson = JSON.stringify(values.map(encodeSqlParam));
    const result = await this.plugin.execute({
      dbName: this.dbName,
      sql: statement,
      paramsJson,
      mode: 'run',
    });
    return {
      changes: Number(result.changes ?? 0),
      lastInsertRowid: Number(result.lastInsertRowid ?? 0),
    };
  }

  private async runNestedTransaction<T>(
    fn: (tx: SqlClient) => Promise<T>
  ): Promise<T> {
    assert.nonNegativeInteger(
      this.txDepth,
      'transaction nesting depth must be a non-negative integer'
    );
    this.txDepth += 1;
    const sp = `sp_${this.txDepth}`;
    await this.execRun(`SAVEPOINT ${sp}`, []);
    try {
      const result = await fn(this.txClient);
      await this.execRun(`RELEASE SAVEPOINT ${sp}`, []);
      return result;
    } catch (error: unknown) {
      await this.execRun(`ROLLBACK TO SAVEPOINT ${sp}`, []).catch(
        () => undefined
      );
      await this.execRun(`RELEASE SAVEPOINT ${sp}`, []).catch(() => undefined);
      throw error;
    } finally {
      this.txDepth -= 1;
    }
  }

  connect(): Promise<void> {
    return this.runExclusive(async () => {
      await this.plugin.open({ dbName: this.dbName });
    });
  }

  disconnect(): Promise<void> {
    return this.runExclusive(async () => {
      await this.plugin.close({ dbName: this.dbName });
    });
  }

  resetDatabase(): Promise<void> {
    return this.runExclusive(async () => {
      await this.plugin.reset({ dbName: this.dbName });
    });
  }

  query<T extends Record<string, unknown>>(q: Sql<T>): Promise<T[]> {
    return this.runExclusive(
      () => this.execQuery<T>(q.sql, q.values),
      laneOfSql(q.sql)
    );
  }

  async run(q: Sql<unknown>): Promise<RunResult> {
    if (this.preemptRetry !== null) await this.preemptRetry.promise;
    return this.runExclusive(
      () => this.execRun(q.sql, q.values),
      laneOfSql(q.sql)
    );
  }

  private enqueueBackgroundWrite<T>(fn: () => Promise<T>): Promise<T> {
    assert.nonNegativeInteger(
      this.backgroundWritesPending,
      'background write pending count must be a non-negative integer'
    );
    const run =
      this.backgroundWritesPending === 0
        ? fn()
        : this.backgroundWrites.then(fn, fn);
    this.backgroundWritesPending += 1;
    this.backgroundWrites = run.then(
      () => {
        this.backgroundWritesPending -= 1;
      },
      () => {
        this.backgroundWritesPending -= 1;
      }
    );
    return run;
  }

  prepare<T extends Record<string, unknown>>(q: Sql<T>): PreparedStatement<T> {
    const lane = laneOfSql(q.sql);
    return {
      query: (params?: Value[]) =>
        this.runExclusive(
          () => this.execQuery<T>(q.sql, params ?? q.values),
          lane
        ),
      run: async (params?: Value[]) => {
        if (this.preemptRetry !== null) await this.preemptRetry.promise;
        return this.runExclusive(
          () => this.execRun(q.sql, params ?? q.values),
          lane
        );
      },
    };
  }

  private throwIfTxPreempted(): void {
    if (this.txPreempted !== null) throw this.txPreempted;
  }

  private async preemptBackgroundTx(): Promise<void> {
    assert.ok(
      this.activeTxLane !== undefined &&
        this.activeTxLane !== 'foreground-transaction',
      'foreground writes may preempt only an active background transaction'
    );
    const preempted = txPreemptedError();
    this.preemptRetry = Promise.withResolvers<void>();
    this.txPreempted = preempted;
    this.txAbort?.reject(preempted);
    await this.execRun('ROLLBACK', []).catch(() => undefined);
  }

  private async runTransactionOnce<T>(
    fn: (tx: SqlClient) => Promise<T>,
    lane: NativeSqlLane
  ): Promise<T> {
    return this.runExclusive(async () => {
      assert.ok(
        this.activeTxLane === undefined,
        'native SQLite transactions must not overlap on one connection'
      );
      this.txPreempted = null;
      this.txAbort = Promise.withResolvers<never>();
      void this.txAbort.promise.catch(() => undefined);
      this.activeTxLane = lane;
      let began = false;
      let commitPromise: Promise<RunResult> | undefined;
      try {
        await this.execRun('BEGIN', []);
        began = true;
        this.throwIfTxPreempted();
        attachPipelinedCommit(this.txClient, () => {
          if (commitPromise !== undefined) return;
          const pending = this.execRun('COMMIT', []);
          commitPromise = pending;
          void pending.catch(() => undefined);
        });
        const result = await Promise.race([
          fn(this.txClient),
          this.txAbort.promise,
        ]);
        this.throwIfTxPreempted();
        await (commitPromise ?? this.execRun('COMMIT', []));
        return result;
      } catch (error: unknown) {
        if (commitPromise !== undefined) {
          await commitPromise.catch(() => undefined);
        } else if (began) {
          await this.execRun('ROLLBACK', []).catch(() => undefined);
        }
        throw error;
      } finally {
        this.activeTxLane = undefined;
        this.txAbort = null;
        this.txPreempted = null;
      }
    }, lane);
  }

  async transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T> {
    const lane =
      mode === 'foreground-local-write'
        ? 'foreground-transaction'
        : mode === 'read-only-snapshot'
          ? 'read'
          : 'transaction';
    if (lane === 'foreground-transaction') {
      this.foregroundTxWaiting += 1;
      try {
        const pending = this.runTransactionOnce(fn, lane);
        if (
          this.activeTxLane !== undefined &&
          this.activeTxLane !== 'foreground-transaction'
        )
          await this.preemptBackgroundTx();
        return await pending;
      } finally {
        this.foregroundTxWaiting -= 1;
        assert.nonNegativeInteger(
          this.foregroundTxWaiting,
          'foreground transaction wait count must not underflow'
        );
      }
    }
    return this.enqueueBackgroundWrite(() =>
      this.runBackgroundTransaction(fn, lane)
    );
  }

  private async runBackgroundTransaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    lane: NativeSqlLane
  ): Promise<T> {
    assert.ok(
      lane !== 'foreground-transaction',
      'background transaction retry is only for non-foreground lanes'
    );
    try {
      return await this.retryBackgroundTransaction(fn, lane);
    } finally {
      const retry = this.preemptRetry;
      this.preemptRetry = null;
      retry?.resolve();
    }
  }

  private async retryBackgroundTransaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    lane: NativeSqlLane
  ): Promise<T> {
    for (let attempt = 0; attempt < TX_ABORT_RETRY_LIMIT; attempt += 1) {
      try {
        return await this.runTransactionOnce(fn, lane);
      } catch (error: unknown) {
        if (!isRetryableTxAbort(error) || attempt === TX_ABORT_RETRY_LIMIT - 1)
          throw error;
      }
    }
    throw new Error('SQLite transaction retry exhausted');
  }
}

export function createNativeSqliteClient(
  dbName: string,
  plugin: NativeSqlitePlugin = NativeSqlite
): ResettableCapacitorSqlClient {
  return new NativeSqliteClient(dbName, plugin);
}

export function createResettableSqlFactory(
  plugin: NativeSqlitePlugin = NativeSqlite
): {
  readonly createSqlClient: (dbName: string) => SqlClient;
  readonly resetLocalSql: () => Promise<void>;
} {
  const opened = new Map<string, ResettableCapacitorSqlClient>();
  return {
    createSqlClient: (dbName) => {
      const existing = opened.get(dbName);
      if (existing) return existing;
      const client = createNativeSqliteClient(dbName, plugin);
      opened.set(dbName, client);
      return client;
    },
    resetLocalSql: async () => {
      const clients = [...opened.values()];
      opened.clear();
      for (const client of clients) {
        await client.resetDatabase().catch(() => undefined);
      }
    },
  };
}

export function createCapacitorSqlClientPorts(
  plugin: NativeSqlitePlugin = NativeSqlite
):
  | {
      readonly createSqlClient: (dbName: string) => SqlClient;
      readonly resetLocalSql: () => Promise<void>;
    }
  | undefined {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'ios') {
    return undefined;
  }
  return createResettableSqlFactory(plugin);
}
