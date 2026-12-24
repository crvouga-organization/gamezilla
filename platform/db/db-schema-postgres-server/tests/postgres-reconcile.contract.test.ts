import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPostgresCatalog } from '@platform/db-schema-postgres-shared/catalog';
import { postgres } from '@platform/db-schema-postgres-shared/driver';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { defineSchema } from '@platform/db-schema-shared/define-schema';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { databaseUrlFor } from '@platform/postgres-local-shared/ports';
import {
  createPgPool,
  openPgClient,
} from '@platform/sql-client-postgres-server/connect';
import type { PostgresSqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { raw } from '@platform/sql-shared/sql';

type LegacyReconcileDb = {
  readonly sqlClient: PostgresSqlClient;
  readonly stop: () => Promise<void>;
};

async function startLegacyReconcileDb(
  dataDir: string,
  testSchema: string
): Promise<LegacyReconcileDb> {
  const pg = await startEmulatesPostgres({
    dataDir,
    port: await freePostgresPort(),
  });
  const url = databaseUrlFor(pg.port);
  const dbScope = createPostgresDbScope(testSchema);
  const opened = await openPgClient({
    connectionString: url,
    dbScope,
    ensureSchema: true,
  });
  const pooled = createPgPool({
    connectionString: url,
    dbScope,
    max: 1,
  });
  await opened.sqlClient.disconnect();
  return { sqlClient: pooled.sqlClient, stop: pg.stop };
}

async function makeLegacyShape(sqlClient: PostgresSqlClient): Promise<void> {
  await sqlClient.run(
    raw(`ALTER TABLE legacy_puzzle_shape ALTER COLUMN body SET NOT NULL`)
  );
  await sqlClient.run(
    raw(`ALTER TABLE legacy_puzzle_shape ALTER COLUMN rating SET NOT NULL`)
  );
  await sqlClient.run(
    raw(`ALTER TABLE legacy_puzzle_shape ALTER COLUMN rating TYPE integer`)
  );
  await sqlClient.run(
    raw(
      `ALTER TABLE legacy_puzzle_shape ALTER COLUMN created_at SET DEFAULT now()`
    )
  );
}

async function legacyShapeReconcilesInPlace(
  sqlClient: PostgresSqlClient
): Promise<void> {
  await reconcilePostgresSchema(
    sqlClient,
    registerTables([
      defineTable({
        domain: 'legacy_puzzle_shape',
        name: 'legacy_puzzle_shape',
        columns: { rating: 'integer', body: 'text' },
      }),
    ]),
    sqlClient.dbScope
  );

  await makeLegacyShape(sqlClient);

  const schema = defineSchema({
    tables: {
      legacy_puzzle_shape: { rating: 'integer', body: 'text' },
    },
  });
  await postgres(schema, sqlClient).reconcile();

  const catalog = await readPostgresCatalog(sqlClient, schema._declared);
  const table = catalog.tables.get('legacy_puzzle_shape');
  const rating = table?.columns.find((c) => c.name === 'rating');
  const body = table?.columns.find((c) => c.name === 'body');
  const createdAt = table?.columns.find((c) => c.name === 'created_at');
  expect(rating?.type).toBe('integer');
  expect(rating?.physical).toBe('int8');
  expect(rating?.nullable).toBe(true);
  expect(body?.nullable).toBe(true);
  expect(createdAt?.columnDefault).toBeNull();
}

describe('postgres legacy NOT NULL/int4 reconcile (contract)', () => {
  let sqlClient: PostgresSqlClient;
  let stop: () => Promise<void>;
  const testSchema = `contract_${randomUUID().replace(/-/g, '_')}`;
  const dataDir = join(tmpdir(), `pg-reconcile-contract-${randomUUID()}`);

  beforeAll(async () => {
    const db = await startLegacyReconcileDb(dataDir, testSchema);
    sqlClient = db.sqlClient;
    stop = db.stop;
  }, 30_000);

  afterAll(async () => {
    await sqlClient?.disconnect();
    await stop?.();
  });

  test('legacy NOT NULL, int4, and now() default reconcile in place', () =>
    legacyShapeReconcilesInPlace(sqlClient));
});
