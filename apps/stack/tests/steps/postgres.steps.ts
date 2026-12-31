// @io-wall-ok timers

import { expect } from 'bun:test';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { readPostgresCatalog } from '@platform/db-schema-postgres-shared/catalog';
import { planServer } from '@platform/db-schema-shared/plan-server';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { connectPostgresProbe } from '@platform/sql-client-postgres-server/ping';
import { appSchema } from '@product/app-shell-shared/app-schema';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { Then } from './define';
import { requireSecret } from './live-world';

Then(
  'the saved records need no further table changes for this edition',
  async () => {
    const dbScope = appPostgresDbScope();
    const connectionString = requireSecret('DATABASE_URL');
    const { sqlClient } = await connectPostgresProbe(
      () =>
        openPgClient({
          connectionString,
          dbScope,
          clientOptions: { connectionTimeoutMillis: 5000 },
        }),
      wallTimers
    );
    try {
      const declared = appSchema._declared;
      const catalog = await readPostgresCatalog(sqlClient, declared);
      const plan = planServer(declared, catalog, { operations: 'table' });
      const pending = plan.ok
        ? plan.operations.map((op) => JSON.stringify(op))
        : plan.drift.map((d) => `drift ${d.path}: ${d.message}`);
      expect(pending, 'pending DDL — run `bun db:migrate`').toEqual([]);
    } finally {
      await sqlClient.disconnect();
    }
  }
);
