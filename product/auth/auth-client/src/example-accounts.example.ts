import { defineTable } from '@platform/db-schema-shared/define-table';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { defineSub } from '@product/app-module-shared/manifest';

export async function seedAccount(
  db: SqlClient,
  id: string,
  joinedAt: string
): Promise<void> {
  await db.run(sql`
    INSERT INTO auth_users (id, is_anon, created_at, updated_at)
    VALUES (${id}, ${false}, ${joinedAt}, ${joinedAt})
    ON CONFLICT (id) DO NOTHING
  `);
}

const membershipRecords = defineTable({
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

export const EXAMPLE_MEMBERSHIP_SUB = defineSub({
  name: 'example-membership',
  tables: [membershipRecords],
  topicMap: { billing_subscriptions: { topics: () => [] } },
  queries: [],
  mutations: () => Promise.resolve([]),
});
