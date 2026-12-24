import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import {
  CASE_NOW_MS,
  DMN_INPUT,
  type Person,
} from '@product/permissions-shared/people';
import type { AppGrantKey } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import {
  type AppPolicy,
  mutationEnvFor,
  openConformanceDb,
  seedAccess,
} from '@product/permissions-shared/world';
import { defineTable } from '@platform/db-schema-shared/define-table';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';

const billing = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    provider: 'text',
    provider_subscription_id: 'text',
    price_key: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

export function snapshotPolicy(denied: readonly AppGrantKey[]): AppPolicy {
  return {
    ...DEFAULT_PERMISSION_POLICY,
    version: 'current',
    activeFromMs: CASE_NOW_MS,
    restrictions: {
      ...DEFAULT_PERMISSION_POLICY.restrictions,
      testRestriction: { when: 'always', deny: denied, reason: 'restricted' },
    },
    history: [
      { ...DEFAULT_PERMISSION_POLICY, version: 'prior', activeFromMs: 0 },
    ],
  };
}

export async function snapshotWorld(input: {
  readonly person: Person;
  readonly payments: boolean;
  readonly atMs: number;
  readonly policy: AppPolicy;
}) {
  const db = await openConformanceDb([billing]);
  await seedAccess(db, {
    input: {
      [DMN_INPUT.who]: input.person,
      [DMN_INPUT.payments]: input.payments ? 'yes' : 'no',
    },
    nowMs: input.atMs,
    policy: input.policy,
  });
  return { db, env: mutationEnvFor(input.person, input.atMs) };
}

export async function replaceSnapshotPolicy(
  db: SqlClient,
  policy: AppPolicy
): Promise<void> {
  await db.run(
    sql`UPDATE client_config SET value = ${JSON.stringify(policy)} WHERE id = ${ClientConfigKey.permissionPolicy}`
  );
}

export async function refusal(run: () => unknown): Promise<unknown> {
  try {
    await run();
    return null;
  } catch (error) {
    if (!(error instanceof MutationError)) throw error;
    return { code: error.code, message: error.message, meta: error.meta };
  }
}
