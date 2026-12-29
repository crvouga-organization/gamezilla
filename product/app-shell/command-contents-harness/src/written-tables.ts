import type { SqlClient } from '@platform/sql-client-shared/interface';
import { copyPipelinedCommit } from '@platform/sql-client-shared/interface';

const WRITES =
  /(?:INSERT INTO|UPDATE|DELETE FROM|TRUNCATE(?: TABLE)?)\s+"?([a-z_]+)"?/gi;

export function recordWrites(sql: string, written: Set<string>): void {
  for (const [, table = ''] of sql.matchAll(WRITES))
    written.add(table.toLowerCase());
}

function trackingLeaf(inner: SqlClient, written: Set<string>): SqlClient {
  const { runBatch } = inner;
  const wrapped: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => {
      recordWrites(query.strings.join('?'), written);
      return inner.prepare(query);
    },
    run: (query) => {
      recordWrites(query.strings.join('?'), written);
      return inner.run(query);
    },
    ...(runBatch === undefined
      ? {}
      : {
          runBatch: (statements) => {
            for (const statement of statements)
              recordWrites(statement.strings.join('?'), written);
            return runBatch.call(inner, statements);
          },
        }),
    query: (query) => {
      recordWrites(query.strings.join('?'), written);
      return inner.query(query);
    },
    transaction: (work, mode) => inner.transaction(work, mode),
  };
  copyPipelinedCommit(inner, wrapped);
  return wrapped;
}

function trackingTx(inner: SqlClient, written: Set<string>): SqlClient {
  const wrapped: SqlClient = {
    ...trackingLeaf(inner, written),
    transaction: (work, mode) =>
      inner.transaction((tx) => work(trackingLeaf(tx, written)), mode),
  };
  copyPipelinedCommit(inner, wrapped);
  return wrapped;
}

export function trackingWrites(
  inner: SqlClient,
  written: Set<string>
): SqlClient {
  const wrapped: SqlClient = {
    ...trackingLeaf(inner, written),
    transaction: (work, mode) =>
      inner.transaction((tx) => work(trackingTx(tx, written)), mode),
  };
  copyPipelinedCommit(inner, wrapped);
  return wrapped;
}
