import { afterEach, describe, expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { CONTRACT_FACTORIES } from './registry';
import type { MatrixBackend } from './types';

const insert = (id: number) =>
  sql<Record<string, never>>`INSERT INTO notes (id) VALUES (${id})`;
const everything = sql<{ id: number }>`SELECT id FROM notes ORDER BY id`;

const opened: MatrixBackend[] = [];
afterEach(async () => {
  for (const backend of opened.splice(0)) {
    await backend.cleanup(['notes']);
    await backend.close();
  }
});

async function reasonsOf(
  answers: readonly Promise<unknown>[]
): Promise<readonly string[]> {
  const settled = await Promise.allSettled(answers);
  return settled.map((answer) =>
    answer.status === 'rejected' ? String(answer.reason) : 'carried out'
  );
}

describe.each(CONTRACT_FACTORIES.map((factory) => [factory.name, factory]))(
  'a transaction with a failed statement, on %s',
  (_, factory) => {
    const openNotes = async (): Promise<SqlClient> => {
      const backend = await factory.open();
      opened.push(backend);
      const { client } = backend;
      await client.run(sql`CREATE TABLE notes (id INTEGER PRIMARY KEY)`);
      await client.run(insert(1));
      return client;
    };

    // regression: half-a-transaction-was-saved
    test('saves nothing and says so, even when its body looks away', async () => {
      const client = await openNotes();
      const saving = client.transaction(async (tx) => {
        await tx.run(insert(2));
        await Promise.allSettled([tx.run(insert(1))]);
        return 'saved';
      });
      await expect(saving).rejects.toThrow('rolled back');
      expect(await client.query(everything)).toEqual([{ id: 1 }]);
    });

    test('carries out nothing more', async () => {
      const client = await openNotes();
      const reasons: string[] = [];
      const saving = client.transaction(async (tx) => {
        await Promise.allSettled([tx.run(insert(1))]);
        reasons.push(
          ...(await reasonsOf([
            tx.run(insert(2)),
            tx.query(everything),
            tx.prepare(insert(3)).run(),
          ]))
        );
      });
      await expect(saving).rejects.toThrow('rolled back');
      expect(reasons).toHaveLength(3);
      expect(reasons).not.toContain('carried out');
      expect(await client.query(everything)).toEqual([{ id: 1 }]);
    });

    test('goes on after it went back to a savepoint', async () => {
      const client = await openNotes();
      await client.transaction(async (tx) => {
        await tx.run(insert(2));
        await tx.run(sql`SAVEPOINT before`);
        await Promise.allSettled([tx.run(insert(1))]);
        await tx.run(sql`ROLLBACK TO SAVEPOINT before`);
        await tx.run(insert(3));
      });
      expect(await client.query(everything)).toEqual(
        [1, 2, 3].map((id) => ({ id }))
      );
    });

    test('leaves the next transaction alone', async () => {
      const client = await openNotes();
      await Promise.allSettled([client.transaction((tx) => tx.run(insert(1)))]);
      await client.transaction((tx) => tx.run(insert(2)));
      expect(await client.query(everything)).toEqual([{ id: 1 }, { id: 2 }]);
    });
  }
);
