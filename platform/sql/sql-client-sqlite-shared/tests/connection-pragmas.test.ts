import { expect, test } from 'bun:test';
import { applySqliteSessionPragmas } from '@pkgs/sql-client-sqlite-root-shared-ts/connection-pragmas';

test('session setup sends one ordered batch when supported', async () => {
  const batches: string[][] = [];
  await applySqliteSessionPragmas({
    run: async () => {
      throw new Error('unexpected individual statement');
    },
    runBatch: async (statements) => {
      batches.push(statements.map((statement) => statement.sql));
    },
  });
  const individual: string[] = [];
  await applySqliteSessionPragmas({
    run: async (statement) => {
      individual.push(statement.sql);
      return { changes: 0, lastInsertRowid: 0 };
    },
  });
  expect(individual).toHaveLength(3);
  expect(batches).toEqual([individual]);
});
