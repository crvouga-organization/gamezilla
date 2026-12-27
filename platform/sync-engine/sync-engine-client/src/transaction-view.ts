import type { SqlClient } from '@platform/sql-client-shared/interface';
import { bindTxToDb } from './merge-upsert';
import { markWorkerTransactionDb } from './result-merge';

export function transactionView(tx: SqlClient): SqlClient {
  const runBatch = tx.runBatch;
  const view: SqlClient = {
    connect: async () => {},
    disconnect: async () => {},
    prepare: (q) => tx.prepare(q),
    run: (q) => tx.run(q),
    query: (q) => tx.query(q),
    ...(runBatch === undefined
      ? {}
      : { runBatch: (statements) => runBatch.call(tx, statements) }),
    transaction: async (fn) => fn(view),
  };
  bindTxToDb(view, tx);
  markWorkerTransactionDb(view);
  return view;
}
