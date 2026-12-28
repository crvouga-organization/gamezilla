import { describe, expect, test } from 'bun:test';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { openBatchFixture } from './sqlite-worker.fixture';

async function openFamily() {
  const fixture = await openBatchFixture();
  const { client } = fixture;
  await client.run(sql`CREATE TABLE parent (id INTEGER PRIMARY KEY)`);
  await client.run(
    sql`CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parent (id) DEFERRABLE INITIALLY DEFERRED)`
  );
  return { client, [Symbol.asyncDispose]: fixture[Symbol.asyncDispose] };
}

// regression: failed-commit-blocks-the-database
describe.each([
  { how: 'after its statements', isEarly: false },
  { how: 'together with its statements', isEarly: true },
])('a commit that was sent $how and failed', ({ isEarly }) => {
  test('leaves nothing behind and does not block later work', async () => {
    await using family = await openFamily();
    const { client } = family;
    const lost = client.transaction(async (tx) => {
      const saved = tx.run(sql`INSERT INTO child VALUES (${1}, ${99})`);
      if (isEarly) schedulePipelinedCommit(tx);
      await saved;
    });
    await expect(lost).rejects.toThrow('FOREIGN KEY constraint failed');
    await client.transaction((tx) =>
      tx.run(sql`INSERT INTO parent VALUES (${1})`)
    );
    const rows = await client.query<{ kind: string }>(
      sql`SELECT 'child' AS kind FROM child UNION ALL SELECT 'parent' FROM parent`
    );
    expect(rows).toEqual([{ kind: 'parent' }]);
  });
});
