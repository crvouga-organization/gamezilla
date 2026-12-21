import { expect, test } from 'bun:test';
import { applySqliteSessionPragmas } from '@pkgs/sql-client-sqlite-root-shared-ts/connection-pragmas';

test('session setup sends one ordered batch when supported', async () => {
  const batches: string[][] = [];
  await applySqliteSessionPragmas({
    run: () => Promise.reject(new Error('unexpected individual statement')),
    runBatch: (statements) =>
      new Promise<void>((resolve) => {
        batches.push(statements.map((statement) => statement.sql));

        resolve();
      }),
  });
  const individual: string[] = [];
  await applySqliteSessionPragmas({
    run: (statement) =>
      new Promise((resolve) => {
        individual.push(statement.sql);
        resolve({ changes: 0, lastInsertRowid: 0 });
      }),
  });
  expect(individual).toHaveLength(3);
  expect(batches).toEqual([individual]);
});
