import { retryConflictingTransaction } from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';

export async function retryMutationTransaction<T>(
  db: SqlClient,
  body: (tx: SqlClient) => Promise<T>
): Promise<T> {
  return retryConflictingTransaction(db, body, 'serializable-pipelined-begin');
}
