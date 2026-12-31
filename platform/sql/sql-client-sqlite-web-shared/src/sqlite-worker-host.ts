import { assert } from '@platform/assert-shared/singleton';
import type {
  ProgramResult,
  RunResult,
  SqlClient,
  TransactionProgram,
} from '@platform/sql-client-shared/interface';
import { runSqlStatements } from '@platform/sql-client-shared/statements';
import { createTransactionHealth } from '@platform/sql-client-sqlite-shared/transaction-health';
import type {
  SqliteWorkerOp,
  SqliteWorkerOpenResult,
  SqliteWorkerOps,
  SqliteWorkerPort,
  SqliteWorkerRequest,
  SqliteWorkerResponse,
} from './protocol';
import { isSqliteWorkerRequest } from './protocol';
import { type LoadWatchProgram, QueryProjections } from './query-projection';
import type { SqlWire } from './rpc';
import { serializeError } from './rpc';
import { sqlBatchFromWire, sqlFromWire } from './sql-wire';
import type { WalFolding } from './wal-folding';

export type SqliteWorkerDatabase = SqlClient & {
  exportDatabaseBytes: () => Uint8Array;
  importDatabaseBytes: (bytes: Uint8Array) => void | Promise<void>;
};

export type SqliteWorkerOpenedDatabase = SqliteWorkerOpenResult & {
  readonly db: SqliteWorkerDatabase;
};

type RunProgram = (
  tx: SqlClient,
  program: TransactionProgram
) => Promise<ProgramResult | null>;
type PrepareProgram = (program: TransactionProgram) => Promise<void>;
export type SqliteWorkerBackend = {
  readonly walFolding?: WalFolding;
  open: (dbName: string) => Promise<SqliteWorkerOpenedDatabase>;
  wipe: (dbName: string) => Promise<void>;
};

export type SqliteWorkerHost = {
  handle: (request: SqliteWorkerRequest) => Promise<SqliteWorkerResponse>;
  dispose: () => Promise<void>;
};

type SqliteWorkerResult = SqliteWorkerOps[SqliteWorkerOp]['result'];

const NOTHING_CHANGED: RunResult = { changes: 0, lastInsertRowid: 0 };

function unknownOpError(request: { readonly op?: unknown }): Error {
  return new Error(`SQLite worker: unknown op "${String(request.op)}"`);
}

class SqliteWorkerHostImpl implements SqliteWorkerHost {
  private readonly projections = new QueryProjections();
  private opened: SqliteWorkerOpenedDatabase | null = null;
  private inTx = false;
  private health = createTransactionHealth();

  constructor(
    private readonly backend: SqliteWorkerBackend,
    private readonly runProgram?: RunProgram,
    private readonly loadWatch?: LoadWatchProgram,
    private readonly prepareProgram?: PrepareProgram
  ) {}

  private requireDb(): SqliteWorkerDatabase {
    if (this.opened === null) {
      throw new Error('SQLite worker: database is not open');
    }
    return this.opened.db;
  }

  private endTx(): void {
    this.inTx = false;
    this.health = createTransactionHealth();
    assert.equals(
      this.health.hasFailed(),
      false,
      'a new transaction is healthy'
    );
  }

  private failStatement(error: unknown): never {
    if (this.inTx) this.health.failed(error);
    throw error;
  }

  private async runBegin(
    db: SqliteWorkerDatabase,
    wire: SqlWire
  ): Promise<RunResult> {
    assert.equals(wire.sql, 'BEGIN', 'runBegin requires BEGIN statement');
    try {
      const result = await db.run(sqlFromWire(wire));
      this.inTx = true;
      this.health = createTransactionHealth();
      return result;
    } catch (error: unknown) {
      if (!this.inTx) this.health.failed(error);
      throw error;
    }
  }

  private async runRollback(
    db: SqliteWorkerDatabase,
    wire: SqlWire
  ): Promise<RunResult> {
    assert.equals(
      wire.sql,
      'ROLLBACK',
      'runRollback requires ROLLBACK statement'
    );
    const { health } = this;
    this.endTx();
    const undone = db.run(sqlFromWire(wire));
    return health.hasFailed() ? undone.catch(() => NOTHING_CHANGED) : undone;
  }

  private async runCommit(
    db: SqliteWorkerDatabase,
    wire: SqlWire
  ): Promise<RunResult> {
    assert.equals(wire.sql, 'COMMIT', 'runCommit requires COMMIT statement');
    const { inTx, health } = this;
    this.endTx();
    if (!inTx) health.assertHealthy();
    if (health.hasFailed())
      await db
        .run(sqlFromWire({ sql: 'ROLLBACK', values: [] }))
        .catch(() => undefined);
    health.assertMayCommit();
    return db.run(sqlFromWire(wire));
  }

  private async runOp(wire: SqlWire): Promise<RunResult> {
    const db = this.requireDb();
    if (wire.values.length === 0) {
      if (wire.sql === 'BEGIN') return this.runBegin(db, wire);
      if (wire.sql === 'ROLLBACK') return this.runRollback(db, wire);
      if (wire.sql === 'COMMIT') return this.runCommit(db, wire);
    }
    this.health.assertAccepts(wire.sql);
    try {
      const result = await db.run(sqlFromWire(wire));
      this.health.succeeded(wire.sql);
      return result;
    } catch (error: unknown) {
      this.failStatement(error);
    }
  }

  private async open(dbName: string): Promise<SqliteWorkerOpenResult> {
    assert.nonEmptyString(
      dbName,
      'sqlite worker open requires non-empty dbName'
    );
    await this.closeDb();
    const opened = await this.backend.open(dbName);
    this.opened = opened;
    this.endTx();
    return {
      persistent: opened.persistent,
      vfs: opened.vfs,
      supportsRunBatch: true,
      ...(this.runProgram && { supportsProgram: true }),
    };
  }

  private async closeDb(): Promise<void> {
    this.projections.clear();
    this.endTx();
    const opened = this.opened;
    if (opened === null) return;
    this.opened = null;
    await opened.db.disconnect();
    assert.equals(
      this.opened,
      null,
      'sqlite worker db must be cleared after closeDb'
    );
  }

  private async importOp(bytes: Uint8Array): Promise<null> {
    this.endTx();
    this.projections.clear();
    await this.requireDb().importDatabaseBytes(bytes);
    return null;
  }

  private async closeOp(): Promise<null> {
    await this.closeDb();
    return null;
  }

  private async resetOp(dbName: string): Promise<null> {
    await this.closeDb();
    await this.backend.wipe(dbName);
    return null;
  }

  private async queryOp(wire: SqlWire): Promise<Record<string, unknown>[]> {
    this.health.assertHealthy();
    try {
      return await this.requireDb().query(sqlFromWire(wire));
    } catch (error: unknown) {
      this.failStatement(error);
    }
  }

  private async batchOp(statements: readonly SqlWire[]): Promise<null> {
    this.health.assertHealthy();
    try {
      await runSqlStatements(this.requireDb(), sqlBatchFromWire(statements));
      return null;
    } catch (error: unknown) {
      this.failStatement(error);
    }
  }

  private async program(
    program: TransactionProgram
  ): Promise<ProgramResult | null> {
    this.health.assertHealthy();
    if (!this.inTx)
      throw new Error('SQLite program requires an active transaction');
    if (!this.runProgram) return null;
    try {
      return await this.runProgram(this.requireDb(), program);
    } catch (error) {
      this.failStatement(error);
    }
  }

  private projectQuery(request: SqliteWorkerRequest<'query'>) {
    if ('projection' in request.args)
      return this.projections.run(
        request.args,
        (wire) => this.queryOp(wire),
        this.loadWatch
      );
    return this.queryOp(request.args);
  }

  private async prepareProgramOp(program: TransactionProgram): Promise<null> {
    await this.prepareProgram?.(program);
    return null;
  }

  private async dispatchLifecycle(
    request: SqliteWorkerRequest
  ): Promise<SqliteWorkerResult> {
    switch (request.op) {
      case 'open':
        return this.open(request.args.dbName);
      case 'exportBytes':
        return this.requireDb().exportDatabaseBytes();
      case 'importBytes':
        return this.importOp(request.args.bytes);
      case 'close':
        return this.closeOp();
      case 'resetStore':
        return this.resetOp(request.args.dbName);
      default:
        throw unknownOpError(request);
    }
  }

  private async dispatch(
    request: SqliteWorkerRequest
  ): Promise<SqliteWorkerResult> {
    switch (request.op) {
      case 'query':
        return this.projectQuery(request);
      case 'run':
        return this.runOp(request.args);
      case 'program':
        return this.program(request.args);
      case 'prepareProgram':
        return this.prepareProgramOp(request.args);
      case 'runBatch':
        return this.batchOp(request.args.statements);
      default:
        return this.dispatchLifecycle(request);
    }
  }

  async handle(request: SqliteWorkerRequest): Promise<SqliteWorkerResponse> {
    this.backend.walFolding?.workStarted();
    try {
      const result = await this.dispatch(request);
      return { id: request.id, ok: true, result };
    } catch (error: unknown) {
      return { id: request.id, ok: false, error: serializeError(error) };
    } finally {
      this.backend.walFolding?.workEnded(this.idleDb());
    }
  }

  private idleDb(): SqliteWorkerDatabase | null {
    return this.inTx || this.opened === null ? null : this.opened.db;
  }

  async dispose(): Promise<void> {
    this.backend.walFolding?.workStarted();
    await this.closeDb();
  }
}

export function createSqliteWorkerHost(
  backend: SqliteWorkerBackend,
  runProgram?: RunProgram,
  loadWatch?: LoadWatchProgram,
  prepareProgram?: PrepareProgram
): SqliteWorkerHost {
  return new SqliteWorkerHostImpl(
    backend,
    runProgram,
    loadWatch,
    prepareProgram
  );
}

export function attachSqliteWorkerHost(
  port: SqliteWorkerPort,
  host: SqliteWorkerHost
): () => void {
  let tail: Promise<unknown> = Promise.resolve();
  port.onmessage = (event) => {
    const data = event.data;
    if (!isSqliteWorkerRequest(data)) return;
    if (data.op === 'prepareProgram') {
      void host.handle(data).then((response) => {
        port.postMessage(response);
      });
      return;
    }
    tail = tail.then(
      async () => {
        port.postMessage(await host.handle(data));
      },
      async () => {
        port.postMessage(await host.handle(data));
      }
    );
  };
  return () => {
    port.onmessage = null;
  };
}
