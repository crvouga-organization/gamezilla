import { defineSub } from '@libs/sub-shared-ts/manifest';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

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
