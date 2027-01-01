import { describe, expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import {
  applyConsume,
  consumeQuotaMutation,
} from '@product/permissions-shared/consume-quota-mutation';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { PERMISSIONS_TABLES } from '@product/permissions-shared/tables';

const billingSubscriptionsFixture = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

const DAY0 = Date.parse('2026-09-19T10:00:00.000Z');

async function openDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...PERMISSIONS_TABLES,
      ...CLIENT_CONFIG_TABLES,
      billingSubscriptionsFixture,
    ])
  );
  return db;
}

function countStatements(db: SqlClient): {
  readonly counted: SqlClient;
  readonly statements: string[];
} {
  const statements: string[] = [];
  return {
    statements,
    counted: {
      ...db,
      query: (q) => {
        statements.push(q.sql.trim());
        return db.query(q);
      },
      run: (q) => {
        statements.push(q.sql.trim());
        return db.run(q);
      },
    },
  };
}

describe('consumeQuota fast path', () => {
  test('readAhead warms key and ledger reads, and request-scope cache deduplicates replay charges', async () => {
    const db = await openDb();
    try {
      const { counted, statements } = countStatements(db);
      const scoped = attachRequestReadScope(counted);
      const args = {
        id: 'charge-1',
        quota: ACTION.puzzleRatedSolve,
        idempotencyKey: 'idem-1',
        amount: 1,
      };
      const identity = {
        actorId: 'anon-1',
        accountId: null,
        deviceId: 'dev-1',
        isAnon: true,
      };

      consumeQuotaMutation.readAhead?.(scoped, args, undefined);
      expect(statements).toHaveLength(0);

      consumeQuotaMutation.readAhead?.(scoped, args, identity, () => DAY0);
      expect(statements).toHaveLength(2);
      expect(statements[1]).toContain('consumed_at >=');

      await applyConsume(scoped, identity, args, {
        nowMs: DAY0,
        clientAtMs: DAY0,
      });
      const ledgerSelects = statements.filter((s) =>
        s.includes('FROM permissions_quota_ledger')
      );
      expect(ledgerSelects).toHaveLength(2);

      const beforeReplay = statements.length;
      await applyConsume(scoped, identity, args, {
        nowMs: DAY0,
        clientAtMs: DAY0,
      });
      expect(statements.length).toBe(beforeReplay);

      await expect(
        applyConsume(
          scoped,
          identity,
          { ...args, amount: 2 },
          { nowMs: DAY0, clientAtMs: DAY0 }
        )
      ).rejects.toThrow(MutationError);
    } finally {
      await db.disconnect();
    }
  });
});
