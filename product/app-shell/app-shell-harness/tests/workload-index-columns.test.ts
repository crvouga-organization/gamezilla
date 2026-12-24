import { expect, test } from 'bun:test';
import { requirePresent } from '@product/app-shell-harness/present-value';
import { extractAppWorkload } from '@product/app-shell-server/app-workload';
import { runMigrateIndexReconcile } from '@product/app-shell-server/run-migrate-index-reconcile';
import { appSchema } from '@product/app-shell-shared/app-schema';
import { createHarnessClock } from '@platform/db-indexes-harness/clock';
import { HarnessDb } from '@platform/db-indexes-harness/db';
import { parseWithNodeSqlParser } from '@platform/db-indexes-shared/parse-node-sql';
import { MANAGED_IMPLICIT_COLUMN_NAMES } from '@platform/db-schema-shared/types';
import { createLogger } from '@platform/logger-shared/logger';

test('fresh database workload reconciliation uses only declared columns', async () => {
  const schema = appSchema.snapshot();
  const clock = createHarnessClock(0);
  const db = new HarnessDb({
    clock,
    tables: Object.keys(schema.tables).map((name) => ({
      name,
      estimatedRows: 0,
    })),
  });
  db.parseStatement = (sql) => parseWithNodeSqlParser(sql, 'PostgreSQL');
  const execute = db.execute.bind(db);
  db.execute = async (action, deadline) => {
    if (action.kind === 'create' && action.definition !== null) {
      const definition = action.definition;
      const columns = requirePresent(
        schema.tables[definition.table],
        `the declared table ${definition.table}`
      );
      for (const column of [
        ...definition.columns.map((key) => key.name),
        ...definition.include,
      ]) {
        expect(
          [...MANAGED_IMPLICIT_COLUMN_NAMES, ...Object.keys(columns)],
          `${definition.table}.${column}`
        ).toContain(column);
      }
    }
    return execute(action, deadline);
  };
  await runMigrateIndexReconcile({
    manifest: await extractAppWorkload(),
    db,
    clock,
    leaseOwner: 'test-reconciler',
    logger: createLogger({
      name: 'test:workload-indexes',
      level: 'silent',
      now: clock.now,
    }),
  });
  const indexes = await db.introspectIndexes();
  expect(indexes.length).toBeGreaterThan(0);
  expect(
    indexes.some(
      (index) =>
        index.table === 'auth_account_devices' &&
        index.columns[0] === 'device_id'
    )
  ).toBe(true);
  expect(
    indexes.some(
      (index) =>
        index.table === 'population_live_sessions' &&
        index.columns[0] === 'heartbeat_at'
    )
  ).toBe(true);
});
