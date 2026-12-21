import { retryConflictingTransaction } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

export function retryMutationTransaction<T>(
  db: SqlClient,
  body: (tx: SqlClient) => Promise<T>
): Promise<T> {
  return new Promise<T>((resolve) => {
    resolve(
      retryConflictingTransaction(db, body, 'serializable-pipelined-begin')
    );
  });
}
