import { expect, test } from 'bun:test';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { reconcileDeclaredPostgresSchemas } from '@libs/runtime-server-ts/reconcile-declared-schemas';
import { reconcilePostgres } from '@libs/runtime-server-ts/reconcile-postgres';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { startMockingbirdPostgres } from '@pkgs/postgres-mockingbird-server-ts/start';
import { createPgPool } from '@pkgs/sql-client-postgres-server-ts/connect';
import sql from '@pkgs/sql-root-shared-ts/sql';

// regression: mockingbird-postgres-index-validity
// regression: mockingbird-postgres-regnamespace-equality
// regression: workspace-run-launches-unsupported-mockingbird-postgres
test('the application schema reconciles twice over the Mockingbird wire server', async () => {
  const failures: { sql: string; status: string }[] = [];
  const server = await startMockingbirdPostgres({
    port: 0,
    store: new ObjectStoreImplInMemory(),
    onLog: (entry) => {
      if (entry.status !== 'ok')
        failures.push({ sql: entry.sql, status: entry.status });
    },
  });
  const dbScope = appPostgresDbScope();
  const { pool, sqlClient } = createPgPool({
    connectionString: server.url,
    dbScope,
    max: 1,
  });
  let ids = 0;
  try {
    const args = {
      sqlClient,
      dbScope,
      logger: createNoopLogger(),
      clock: { now: () => 1_717_200_000_000 },
      createId: () => `mockingbird-reconcile-${String(++ids)}`,
    };
    await reconcilePostgres(args);
    await reconcilePostgres(args);
    expect(
      await sqlClient.query(
        sql<{ schema: string }>`SELECT current_schema() AS schema`
      )
    ).toEqual([{ schema: 'public' }]);
  } catch (error) {
    throw new Error(JSON.stringify(failures), { cause: error });
  } finally {
    await pool.end();
    await server.stop();
  }
});

// regression: reconcile-lock-stale-snapshot
test('servers booting together apply a missing column once', async () => {
  const server = await startMockingbirdPostgres({
    port: 0,
    store: new ObjectStoreImplInMemory(),
  });
  const dbScope = appPostgresDbScope();
  const connections = [1, 2, 3, 4].map(() =>
    createPgPool({ connectionString: server.url, dbScope, max: 1 })
  );
  const reconcile = (index: number) =>
    reconcileDeclaredPostgresSchemas({
      sqlClient: present(connections[index], 'connection').sqlClient,
      dbScope,
      logger: createNoopLogger(),
      skipAdvisoryLock: false,
      skipIndexReconcile: true,
    });
  try {
    await reconcile(0);
    await present(connections[0], 'connection').sqlClient.run(
      sql`ALTER TABLE outbox_deliveries DROP COLUMN last_error`
    );
    const outcomes = await Promise.allSettled(
      connections.map((_, index) => reconcile(index))
    );
    expect(outcomes.filter(({ status }) => status === 'rejected')).toEqual([]);
  } finally {
    for (const { pool } of connections) await pool.end();
    await server.stop();
  }
}, 30_000);
