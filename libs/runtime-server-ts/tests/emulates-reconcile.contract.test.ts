import { expect, test } from 'bun:test';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { reconcileDeclaredPostgresSchemas } from '@libs/runtime-server-ts/reconcile-declared-schemas';
import { reconcilePostgres } from '@libs/runtime-server-ts/reconcile-postgres';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { indexFingerprintName } from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { createPgPool } from '@pkgs/sql-client-postgres-server-ts/connect';
import sql, { ident } from '@pkgs/sql-root-shared-ts/sql';

// regression: emulates-postgres-index-validity
// regression: emulates-postgres-regnamespace-equality
// regression: workspace-run-launches-unsupported-emulates-postgres
test('the application schema reconciles twice over the Emulates wire server', async () => {
  const failures: { sql: string; status: string }[] = [];
  const server = await startEmulatesPostgres({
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
      createId: () => `emulates-reconcile-${String(++ids)}`,
    };
    await reconcilePostgres(args);
    await reconcilePostgres(args);
    await sqlClient.run(
      sql`ALTER TABLE outbox_deliveries DROP COLUMN last_error`
    );
    await expect(reconcilePostgres(args)).rejects.toThrow(
      'live postgres schema drift: unexpected add_column on outbox_deliveries'
    );
    await sqlClient.run(
      sql`ALTER TABLE outbox_deliveries ADD COLUMN last_error text`
    );
    await reconcilePostgres(args);
    const key = ident(
      indexFingerprintName('idp_sessions', ['token_hash'], true)
    );
    await sqlClient.run(sql`DROP INDEX ${key}`);
    await expect(reconcilePostgres(args)).rejects.toThrow(
      'idp_sessions.token_hash: unique index is missing or invalid'
    );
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
  const server = await startEmulatesPostgres({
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
