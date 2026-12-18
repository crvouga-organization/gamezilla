import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';

export type SnapshotDb = {
  readonly query: (
    statement: Sql<Record<string, unknown>>
  ) => Promise<Record<string, unknown>[]>;
} & Partial<Pick<SqlClient, 'transaction'>>;

type Reader = Pick<SnapshotDb, 'query'>;

const ABORTED_TRANSACTION = '25P02';

function isAbortedTransaction(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === ABORTED_TRANSACTION
  );
}

function isolatingFailures(tx: Pick<SqlClient, 'query' | 'run'>): Reader {
  let turn: Promise<unknown> = Promise.resolve();
  async function isolated<T extends Record<string, unknown>>(
    statement: Sql<T>
  ): Promise<T[]> {
    await tx.run(sql`SAVEPOINT sync_engine_read`);
    try {
      return await tx.query(statement);
    } catch (error) {
      await tx.run(sql`ROLLBACK TO SAVEPOINT sync_engine_read`);
      throw error;
    } finally {
      await tx.run(sql`RELEASE SAVEPOINT sync_engine_read`);
    }
  }
  return propagateRequestMeta(tx, {
    query<T extends Record<string, unknown>>(statement: Sql<T>) {
      const result = turn.then(() => isolated(statement));
      turn = result.catch(() => undefined);
      return result;
    },
  });
}

export async function inSnapshot<T>(
  db: SnapshotDb,
  read: (tx: Reader) => Promise<T>
): Promise<T> {
  if (db.transaction === undefined) return read(db);
  try {
    return await db.transaction(read, 'read-only-snapshot');
  } catch (error) {
    if (!isAbortedTransaction(error)) throw error;
    return db.transaction(
      (tx) => read(isolatingFailures(tx)),
      'read-only-snapshot'
    );
  }
}
