import { describe, expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  QUOTA_NOT_CHARGED,
  requireChargedInMutation,
} from '@product/permissions-shared/mutation-permission';
import type { Person } from '@product/permissions-shared/people';
import { CASE_NOW_MS, DMN_INPUT } from '@product/permissions-shared/people';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import {
  mutationEnvFor,
  openConformanceDb,
  seedAccess,
} from '@product/permissions-shared/world';

const billingSubscriptionsFixture = defineTable({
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

const DAY_MS = 86_400_000;
const LIMIT = 20;
const PREFIX = `${ACTION.puzzleRatedSolve}:p1:`;

type Charge = {
  readonly key: string;
  readonly atMs: number;
  readonly deleted?: boolean;
};

async function world(person: Person): Promise<SqlClient> {
  const db = await openConformanceDb([billingSubscriptionsFixture]);
  await seedAccess(db, {
    input: { [DMN_INPUT.who]: person },
    policy: buildPermissionPolicy({
      usageLimits: { ratedPuzzles: { guest: LIMIT, account: null } },
    }),
    nowMs: CASE_NOW_MS,
  });
  return db;
}

async function charge(
  db: SqlClient,
  owner: string,
  row: Charge
): Promise<void> {
  const at = new Date(row.atMs).toISOString();
  await db.run(sql`
    INSERT INTO permissions_quota_ledger (
      id, owner_id, quota, idempotency_key, amount, consumed_at,
      policy_version, created_at, updated_at, deleted_at
    ) VALUES (
      ${`row-${row.key}`}, ${owner}, ${ACTION.puzzleRatedSolve}, ${row.key},
      ${1}, ${at}, ${'seeded'}, ${at}, ${at}, ${row.deleted === true ? at : null}
    )
  `);
}

function othersToday(count: number): readonly Charge[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `${ACTION.puzzleRatedSolve}:other-${String(i)}:today`,
    atMs: CASE_NOW_MS,
  }));
}

async function verdict(
  person: Person,
  charges: readonly Charge[]
): Promise<{ readonly code: string | null; readonly meta: unknown }> {
  const db = await world(person);
  const env = mutationEnvFor(person, CASE_NOW_MS);
  try {
    for (const row of charges) await charge(db, env.actorId, row);
    const { tx } = wrapMutationDb(db, env);
    await requireChargedInMutation(
      { tx, env },
      { quota: ACTION.puzzleRatedSolve, keyPrefix: PREFIX }
    );
    return { code: null, meta: undefined };
  } catch (error) {
    if (!(error instanceof MutationError)) throw error;
    return { code: error.code, meta: error.meta };
  } finally {
    await db.disconnect();
  }
}

describe('requireChargedInMutation', () => {
  test('a charge for the action passes, even with the quota used up', async () => {
    const charges = [{ key: `${PREFIX}today`, atMs: CASE_NOW_MS }];
    expect((await verdict('guest', charges)).code).toBeNull();
    expect(
      (await verdict('guest', [...charges, ...othersToday(LIMIT)])).code
    ).toBeNull();
  });

  test("a charge from before today's window counts", async () => {
    const charges = [
      { key: `${PREFIX}yesterday`, atMs: CASE_NOW_MS - DAY_MS },
      ...othersToday(LIMIT),
    ];
    expect((await verdict('guest', charges)).code).toBeNull();
  });

  test('no charge while one more is allowed: not charged', async () => {
    expect((await verdict('guest', [])).code).toBe(QUOTA_NOT_CHARGED);
  });

  test('no charge with the quota used up: the quota decision refuses', async () => {
    const refused = await verdict('guest', othersToday(LIMIT));
    expect(refused.code).toBe('quota_exhausted');
    expect(refused.meta).toMatchObject({
      decision: { allowed: false, reason: 'quota_exhausted' },
    });
  });

  test('another action whose id extends this one is not its charge', async () => {
    const charges = [
      { key: `${ACTION.puzzleRatedSolve}:p10:today`, atMs: CASE_NOW_MS },
    ];
    expect((await verdict('guest', charges)).code).toBe(QUOTA_NOT_CHARGED);
  });

  test('a removed charge does not count', async () => {
    const charges = [
      { key: `${PREFIX}today`, atMs: CASE_NOW_MS, deleted: true },
    ];
    expect((await verdict('guest', charges)).code).toBe(QUOTA_NOT_CHARGED);
  });

  test('someone with no limit needs no charge', async () => {
    expect(
      (await verdict('account without a subscription', [])).code
    ).toBeNull();
    expect((await verdict('subscriber', [])).code).toBeNull();
  });
});
