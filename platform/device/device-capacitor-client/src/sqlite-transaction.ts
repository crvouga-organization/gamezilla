import { assert } from '@platform/assert-shared/singleton';
import {
  attachPipelinedCommit,
  type RunResult,
  type SqlClient,
} from '@platform/sql-client-shared/interface';
import { txPreemptedError } from '@platform/sql-client-sqlite-shared/preemption';
import { createTransactionHealth } from '@platform/sql-client-sqlite-shared/transaction-health';
import type { Value } from '@platform/sql-shared/sql';

export type NativeStatements = {
  execQuery<T extends Record<string, unknown>>(
    statement: string,
    values: readonly Value[]
  ): Promise<T[]>;
  execRun(statement: string, values: readonly Value[]): Promise<RunResult>;
};

const ended = (): Error => new Error('This SQLite transaction has ended');

export class NativeTransaction {
  private refusal: Error | null = null;
  private commit: Promise<RunResult> | null = null;
  private body: Promise<unknown> = Promise.resolve();
  private savepoints = 0;
  private readonly health = createTransactionHealth();
  private readonly interruption = Promise.withResolvers<never>();
  private readonly client = this.createClient();

  constructor(
    private readonly statements: NativeStatements,
    private readonly onCommit: () => void
  ) {
    assert.defined(statements, 'a native transaction needs its connection');
    void this.interruption.promise.catch(() => undefined);
  }

  async perform<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
    assert.ok(this.commit === null, 'a native transaction is performed once');
    await this.statements.execRun('BEGIN', []);
    try {
      if (this.refusal !== null) throw this.refusal;
      const body = fn(this.client);
      this.body = body;
      const result = await Promise.race([body, this.interruption.promise]);
      await this.sendCommit();
      this.health.assertMayCommit();
      return result;
    } catch (error: unknown) {
      await this.undo();
      throw error;
    }
  }

  async bodyEnds(): Promise<void> {
    await Promise.allSettled([this.body]);
  }

  preempt(): void {
    if (this.refusal !== null) return;
    assert.ok(
      this.commit === null,
      'a native transaction is interrupted only before its commit is sent'
    );
    this.refusal = txPreemptedError();
    this.interruption.reject(this.refusal);
  }

  private sendCommit(): Promise<RunResult> {
    this.refusal ??= ended();
    assert.defined(
      this.refusal,
      'a native transaction takes no statement after its commit'
    );
    if (this.commit === null) {
      this.commit = this.statements.execRun('COMMIT', []);
      this.onCommit();
    }
    return this.commit;
  }

  private async undo(): Promise<void> {
    this.refusal ??= ended();
    assert.defined(
      this.refusal,
      'a native transaction that is undone takes no more statements'
    );
    const isCommitted = await this.commit?.then(
      () => true,
      () => false
    );
    if (isCommitted === true) return;
    await this.statements.execRun('ROLLBACK', []).catch(() => undefined);
  }

  private async ask<T>(statement: string, send: () => Promise<T>): Promise<T> {
    if (this.refusal !== null) throw this.refusal;
    this.health.assertAccepts(statement);
    try {
      const answer = await send();
      this.health.succeeded(statement);
      return answer;
    } catch (error: unknown) {
      this.health.failed(error);
      throw error;
    }
  }

  private createClient(): SqlClient {
    const read = <T extends Record<string, unknown>>(
      statement: string,
      values: readonly Value[]
    ): Promise<T[]> =>
      this.ask(statement, () =>
        this.statements.execQuery<T>(statement, values)
      );
    const run = (
      statement: string,
      values: readonly Value[]
    ): Promise<RunResult> =>
      this.ask(statement, () => this.statements.execRun(statement, values));
    return attachPipelinedCommit<SqlClient>(
      {
        connect: () => Promise.resolve(),
        disconnect: () => Promise.resolve(),
        query: ({ sql, values }) => read(sql, values),
        run: ({ sql, values }) => run(sql, values),
        prepare: ({ sql, values }) => ({
          query: (params) => read(sql, params ?? values),
          run: (params) => run(sql, params ?? values),
        }),
        transaction: (fn) => this.nest(fn, (statement) => run(statement, [])),
      },
      () => {
        if (this.refusal === null)
          void this.sendCommit().catch(() => undefined);
      }
    );
  }

  private async nest<T>(
    fn: (tx: SqlClient) => Promise<T>,
    run: (statement: string) => Promise<RunResult>
  ): Promise<T> {
    this.savepoints += 1;
    assert.positiveInteger(this.savepoints, 'savepoints are counted from one');
    const savepoint = `sp_${this.savepoints}`;
    await run(`SAVEPOINT ${savepoint}`);
    try {
      const result = await fn(this.client);
      await run(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error: unknown) {
      await run(`ROLLBACK TO SAVEPOINT ${savepoint}`).catch(() => undefined);
      await run(`RELEASE SAVEPOINT ${savepoint}`).catch(() => undefined);
      throw error;
    }
  }
}
