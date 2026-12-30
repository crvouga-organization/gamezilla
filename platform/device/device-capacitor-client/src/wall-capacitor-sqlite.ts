import { Capacitor, registerPlugin } from '@capacitor/core';
import { assert } from '@platform/assert-shared/singleton';
import type {
  PreparedStatement,
  RunResult,
  SqlClient,
  SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import {
  createWriteOrder,
  type WriteKind,
} from '@platform/sql-client-shared/write-order';
import type { Sql, Value } from '@platform/sql-shared/sql';
import {
  createNativeSqlQueue,
  laneOfSql,
  type NativeSqlLane,
} from './sqlite-queue';
import {
  isRetryableTxAbort,
  type NativeStatements,
  NativeTransaction,
} from './sqlite-transaction';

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

function writeKindOf(q: Sql<unknown>): WriteKind {
  return laneOfSql(q.sql) === undefined ? 'save' : 'bookkeeping';
}

class NativeSqliteClient implements ResettableCapacitorSqlClient {
  private readonly runExclusive = createNativeSqlQueue();
  private readonly order = createWriteOrder();
  private readonly statements: NativeStatements;
  private activeTxLane: NativeSqlLane | undefined;
  private running: NativeTransaction | null = null;
  private opened = false;

  constructor(
    private readonly dbName: string,
    private readonly plugin: NativeSqlitePlugin
  ) {
    assert.nonEmptyString(
      dbName,
      'NativeSqliteClient dbName must be non-empty'
    );
    assert.defined(plugin, 'NativeSqliteClient plugin must be defined');
    this.statements = {
      execQuery: (statement, values) => this.execQuery(statement, values),
      execRun: (statement, values) => this.execRun(statement, values),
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

  connect(): Promise<void> {
    assert.defined(this.plugin, 'NativeSqliteClient plugin must be defined');
    return this.runExclusive(async () => {
      await this.plugin.open({ dbName: this.dbName });
      this.opened = true;
    });
  }

  disconnect(): Promise<void> {
    assert.defined(this.plugin, 'NativeSqliteClient plugin must be defined');
    this.opened = false;
    this.order.letGo(new Error('Native SQLite database closed'));
    return this.runExclusive(async () => {
      await this.plugin.close({ dbName: this.dbName });
    });
  }

  resetDatabase(): Promise<void> {
    assert.defined(this.plugin, 'NativeSqliteClient plugin must be defined');
    this.opened = false;
    this.order.letGo(new Error('Native SQLite database reset'));
    return this.runExclusive(async () => {
      await this.plugin.reset({ dbName: this.dbName });
      this.opened = true;
    });
  }

  private async ensureOpenLocked(): Promise<void> {
    assert.defined(this.plugin, 'NativeSqliteClient plugin must be defined');
    if (this.opened) return;
    await this.plugin.open({ dbName: this.dbName });
    this.opened = true;
  }

  query<T extends Record<string, unknown>>(q: Sql<T>): Promise<T[]> {
    return this.read(q, q.values);
  }

  run(q: Sql<unknown>): Promise<RunResult> {
    return this.save(q, q.values);
  }

  prepare<T extends Record<string, unknown>>(q: Sql<T>): PreparedStatement<T> {
    return {
      query: (params?: Value[]) => this.read(q, params ?? q.values),
      run: (params?: Value[]) => this.save(q, params ?? q.values),
    };
  }

  private read<T extends Record<string, unknown>>(
    q: Sql<T>,
    values: readonly Value[]
  ): Promise<T[]> {
    return this.runExclusive(async () => {
      await this.ensureOpenLocked();
      return this.execQuery<T>(q.sql, values);
    }, laneOfSql(q.sql));
  }

  private save(q: Sql<unknown>, values: readonly Value[]): Promise<RunResult> {
    return this.order.inOrder(writeKindOf(q), () =>
      this.runExclusive(async () => {
        await this.ensureOpenLocked();
        return this.execRun(q.sql, values);
      }, laneOfSql(q.sql))
    );
  }

  private runTransactionOnce<T>(
    fn: (tx: SqlClient) => Promise<T>,
    lane: NativeSqlLane
  ): Promise<T> {
    return this.runExclusive(async () => {
      assert.ok(
        this.activeTxLane === undefined,
        'native SQLite transactions must not overlap on one connection'
      );
      await this.ensureOpenLocked();
      const transaction = new NativeTransaction(this.statements);
      this.activeTxLane = lane;
      this.running = transaction;
      try {
        return await transaction.perform(fn);
      } finally {
        this.activeTxLane = undefined;
        this.running = null;
      }
    }, lane);
  }

  transaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    mode?: SqlTransactionMode
  ): Promise<T> {
    if (mode === 'foreground-local-write')
      return this.order.inOrder('urgent', () =>
        this.runForegroundTransaction(fn)
      );
    const lane = mode === 'read-only-snapshot' ? 'read' : 'transaction';
    return this.order.inOrder('transaction', (letGo) =>
      this.runBackgroundTransaction(fn, lane, letGo)
    );
  }

  private runForegroundTransaction<T>(
    fn: (tx: SqlClient) => Promise<T>
  ): Promise<T> {
    const pending = this.runTransactionOnce(fn, 'foreground-transaction');
    if (this.activeTxLane !== 'foreground-transaction') this.running?.preempt();
    return pending;
  }

  private async runBackgroundTransaction<T>(
    fn: (tx: SqlClient) => Promise<T>,
    lane: NativeSqlLane,
    letGo: AbortSignal
  ): Promise<T> {
    assert.ok(
      lane !== 'foreground-transaction',
      'background transaction retry is only for non-foreground lanes'
    );
    for (let attempt = 0; attempt < TX_ABORT_RETRY_LIMIT; attempt += 1) {
      try {
        return await this.runTransactionOnce(fn, lane);
      } catch (error: unknown) {
        if (!isRetryableTxAbort(error) || attempt === TX_ABORT_RETRY_LIMIT - 1)
          throw error;
        letGo.throwIfAborted();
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
