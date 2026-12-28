import { assert } from '@platform/assert-shared/singleton';
import {
  attachPipelinedCommit,
  type PreparedStatement,
  type RunResult,
  type SqlClient,
} from '@platform/sql-client-shared/interface';
import type { Sql, Value } from '@platform/sql-shared/sql';
import type { NativeSqlLane } from './sqlite-queue';

export type NativeStatements = {
  readonly execQuery: <T extends Record<string, unknown>>(
    statement: string,
    values: readonly Value[]
  ) => Promise<T[]>;
  readonly execRun: (
    statement: string,
    values: readonly Value[]
  ) => Promise<RunResult>;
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
  private ended: Error | null = null;
  private commit: Promise<RunResult> | null = null;
  private savepoints = 0;
  private readonly preemption = Promise.withResolvers<never>();
  private readonly client: SqlClient;

  constructor(
    private readonly native: NativeStatements,
    private readonly lane: NativeSqlLane
  ) {
    assert.oneOf(
      lane,
      ['read', 'transaction', 'foreground-transaction'] as const,
      'a native transaction runs in a lane for transactions'
    );
    void this.preemption.promise.catch(() => undefined);
    this.client = this.openClient();
  }

  private openClient(): SqlClient {
    const client: SqlClient = {
      connect: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
      query: async <T extends Record<string, unknown>>(q: Sql<T>) =>
        this.whileOpen().execQuery<T>(q.sql, q.values),
      run: async (q: Sql<unknown>) => this.whileOpen().execRun(q.sql, q.values),
      prepare: <T extends Record<string, unknown>>(
        q: Sql<T>
      ): PreparedStatement<T> => ({
        query: async (params?: Value[]) =>
          this.whileOpen().execQuery<T>(q.sql, params ?? q.values),
        run: async (params?: Value[]) =>
          this.whileOpen().execRun(q.sql, params ?? q.values),
      }),
      transaction: <T>(fn: (nested: SqlClient) => Promise<T>) =>
        this.runNested(fn),
    };
    return attachPipelinedCommit(client, () => {
      if (this.ended === null) void this.commitOnce().catch(() => undefined);
    });
  }

  private whileOpen(): NativeStatements {
    if (this.ended !== null) throw this.ended;
    return this.native;
  }

  private commitOnce(): Promise<RunResult> {
    assert.ok(this.ended === null, 'only an open transaction can commit');
    this.commit ??= this.native.execRun('COMMIT', []);
    return this.commit;
  }

  private async runNested<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
    assert.nonNegativeInteger(
      this.savepoints,
      'transaction nesting depth must be a non-negative integer'
    );
    this.savepoints += 1;
    const sp = `sp_${this.savepoints}`;
    await this.whileOpen().execRun(`SAVEPOINT ${sp}`, []);
    try {
      const result = await fn(this.client);
      await this.whileOpen().execRun(`RELEASE SAVEPOINT ${sp}`, []);
      return result;
    } catch (error: unknown) {
      if (this.ended === null) {
        await this.native
          .execRun(`ROLLBACK TO SAVEPOINT ${sp}`, [])
          .catch(() => undefined);
        await this.native
          .execRun(`RELEASE SAVEPOINT ${sp}`, [])
          .catch(() => undefined);
      }
      throw error;
    } finally {
      this.savepoints -= 1;
    }
  }

  canBePreempted(): boolean {
    return (
      this.lane !== 'foreground-transaction' &&
      this.commit === null &&
      this.ended === null
    );
  }

  preempt(): void {
    assert.ok(
      this.canBePreempted(),
      'foreground writes may preempt only a background transaction that is not committing'
    );
    this.ended = txPreemptedError();
    this.preemption.reject(this.ended);
  }

  async run<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
    assert.ok(
      this.ended === null && this.commit === null,
      'a native transaction runs only once'
    );
    await this.native.execRun('BEGIN', []);
    try {
      this.whileOpen();
      const result = await Promise.race([
        fn(this.client),
        this.preemption.promise,
      ]);
      this.whileOpen();
      await this.commitOnce();
      return result;
    } catch (error: unknown) {
      const undo = this.commit ?? this.native.execRun('ROLLBACK', []);
      await undo.catch(() => undefined);
      throw error;
    } finally {
      this.ended ??= new Error('SQLite transaction is over');
    }
  }
}
