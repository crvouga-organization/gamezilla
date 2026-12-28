import { assert } from '@platform/assert-shared/singleton';
import {
  attachPipelinedCommit,
  type RunResult,
  type SqlClient,
} from '@platform/sql-client-shared/interface';
import type { Sql, Value } from '@platform/sql-shared/sql';

export type NativeStatements = {
  execQuery<T extends Record<string, unknown>>(
    statement: string,
    values: readonly Value[]
  ): Promise<T[]>;
  execRun(statement: string, values: readonly Value[]): Promise<RunResult>;
};

const TX_PREEMPTED = 'E_TX_PREEMPTED';

function txPreemptedError(): Error {
  const error = new Error('Transaction preempted by a foreground write');
  error.name = 'TxPreemptedError';
  return Object.assign(error, { code: TX_PREEMPTED });
}

export function isRetryableTxAbort(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === TX_PREEMPTED
  );
}

export class NativeTransaction {
  private readonly client: SqlClient;
  private readonly interruption = Promise.withResolvers<never>();
  private preempted: Error | null = null;
  private commit: Promise<RunResult> | null = null;
  private isOver = false;
  private hasFailedStatement = false;
  private depth = 0;

  constructor(private readonly statements: NativeStatements) {
    assert.defined(statements, 'a native transaction needs its connection');
    void this.interruption.promise.catch(() => undefined);
    this.client = attachPipelinedCommit(this.createClient(), () => {
      if (!this.isOver) void this.sendCommit().catch(() => undefined);
    });
  }

  async perform<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
    assert.ok(!this.isOver, 'a native transaction is performed once');
    await this.statements.execRun('BEGIN', []);
    try {
      this.throwIfPreempted();
      const result = await Promise.race([
        fn(this.client),
        this.interruption.promise,
      ]);
      this.throwIfPreempted();
      await this.sendCommit();
      if (this.hasFailedStatement)
        throw new Error(
          'SQLite transaction rolled back after a failed statement'
        );
      return result;
    } catch (error: unknown) {
      await this.undo();
      throw error;
    } finally {
      this.isOver = true;
    }
  }

  preempt(): void {
    if (this.isOver) return;
    assert.ok(
      this.commit === null,
      'a native transaction is interrupted only before its commit is sent'
    );
    this.isOver = true;
    this.preempted = txPreemptedError();
    this.interruption.reject(this.preempted);
  }

  private throwIfPreempted(): void {
    if (this.preempted !== null) throw this.preempted;
  }

  private sendCommit(): Promise<RunResult> {
    assert.ok(
      this.preempted === null,
      'an interrupted native transaction is never committed'
    );
    this.isOver = true;
    this.commit ??= this.statements.execRun('COMMIT', []);
    return this.commit;
  }

  private async undo(): Promise<void> {
    const isCommitted = await this.commit?.then(
      () => true,
      () => false
    );
    if (isCommitted === true) return;
    await this.statements.execRun('ROLLBACK', []).catch(() => undefined);
  }

  private async ask<T>(send: () => Promise<T>): Promise<T> {
    this.throwIfPreempted();
    if (this.isOver) throw new Error('This SQLite transaction has ended');
    assert.ok(
      this.commit === null,
      'a native transaction takes no statement after its commit'
    );
    try {
      return await send();
    } catch (error: unknown) {
      this.hasFailedStatement = true;
      throw error;
    }
  }

  private execQuery<T extends Record<string, unknown>>(
    statement: string,
    values: readonly Value[]
  ): Promise<T[]> {
    return this.ask(() => this.statements.execQuery<T>(statement, values));
  }

  private execRun(
    statement: string,
    values: readonly Value[]
  ): Promise<RunResult> {
    return this.ask(() => this.statements.execRun(statement, values));
  }

  private createClient(): SqlClient {
    return {
      connect: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
      query: <T extends Record<string, unknown>>(q: Sql<T>) =>
        this.execQuery<T>(q.sql, q.values),
      run: (q) => this.execRun(q.sql, q.values),
      prepare: <T extends Record<string, unknown>>(q: Sql<T>) => ({
        query: (params) => this.execQuery<T>(q.sql, params ?? q.values),
        run: (params) => this.execRun(q.sql, params ?? q.values),
      }),
      transaction: (fn) => this.nest(fn),
    };
  }

  private async nest<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
    assert.nonNegativeInteger(
      this.depth,
      'transaction nesting depth must be a non-negative integer'
    );
    this.depth += 1;
    const savepoint = `sp_${this.depth}`;
    try {
      await this.execRun(`SAVEPOINT ${savepoint}`, []);
      const result = await fn(this.client);
      await this.execRun(`RELEASE SAVEPOINT ${savepoint}`, []);
      return result;
    } catch (error: unknown) {
      await this.execRun(`ROLLBACK TO SAVEPOINT ${savepoint}`, []).catch(
        () => undefined
      );
      await this.execRun(`RELEASE SAVEPOINT ${savepoint}`, []).catch(
        () => undefined
      );
      throw error;
    } finally {
      this.depth -= 1;
    }
  }
}
