import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import sql from '@platform/sql-shared/sql';
import { openStackSql } from '@product/test-world-harness/postgres-handle';

test('a stack fixture write survives a commit by the running application', async () => {
  // regression: stack-fixture-write-loses-to-live-server
  const server = await startEmulatesPostgres({
    port: 0,
    store: new ObjectStoreImplInMemory(),
  });
  const noWait = { wait: () => Promise.resolve(), random: () => 0 };
  const fixtures = await openStackSql(server.url, noWait);
  const application = await openStackSql(server.url, noWait);
  const names = sql<{ name: string }>`
    SELECT name FROM public.stack_fixture_names ORDER BY name`;
  let attempts = 0;
  try {
    await application.sqlClient.run(
      sql`CREATE TABLE public.stack_fixture_names (name text PRIMARY KEY)`
    );
    await fixtures.sqlClient.transaction(async (tx) => {
      attempts += 1;
      await tx.run(
        sql`INSERT INTO public.stack_fixture_names VALUES (${'fixture'})`
      );
      if (attempts === 1)
        await application.sqlClient.run(
          sql`INSERT INTO public.stack_fixture_names VALUES (${'application'})`
        );
    });
    expect(attempts).toBe(2);
    expect(await application.sqlClient.query(names)).toEqual([
      { name: 'application' },
      { name: 'fixture' },
    ]);
  } finally {
    await fixtures.disconnect();
    await application.disconnect();
    await server.stop();
  }
});
