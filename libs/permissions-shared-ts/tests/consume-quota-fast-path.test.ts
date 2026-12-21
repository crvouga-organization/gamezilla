import { describe, expect, test } from 'bun:test';
import { CLIENT_CONFIG_TABLES } from '@libs/app-config-shared-ts/tables';
import {
  applyConsume,
  consumeQuotaMutation,
} from '@libs/permissions-shared-ts/consume-quota-mutation';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { PERMISSIONS_TABLES } from '@libs/permissions-shared-ts/tables';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';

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

      consumeQuotaMutation.readAhead?.(scoped, args, identity);
      expect(statements).toHaveLength(2);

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
