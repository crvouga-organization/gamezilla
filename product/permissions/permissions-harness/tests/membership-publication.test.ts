import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { runResultQuery } from '@platform/sync-engine-server/run-result-query';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { membershipRulePreviewRunner } from '@product/permissions-server/membership-rule-preview';
import { publishDeploymentPolicy } from '@product/permissions-server/publish-deployment-policy';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
import { PERMISSIONS_PRIVACY } from '@product/permissions-shared/account-privacy';
import { decideForActor } from '@product/permissions-shared/decide-for-actor';
import { publishMembershipRules } from '@product/permissions-shared/manage-membership-rules';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  ACTION,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { permissionPolicyForAdmins } from '@product/permissions-shared/permission-policy';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { billingSubscriptionsFixture } from './billing-fixture';

const nowMs = CASE_NOW_MS;
const alice = accountAccessIdentity('alice');
const rules = {
  [PERMISSION.profileApplyTheme]: { value: true },
  [ACTION.puzzleHintUse]: { value: 5, expiresAtMs: Date.UTC(2100, 0, 1) },
};
const env = mutationEnvFor('free account', nowMs);
const adminAccountIds = [env.actorId];

async function deployment() {
  const db = await openConformanceDb([
    billingSubscriptionsFixture,
    syncEngineTopicSeq,
  ]);
  const materialize = () =>
    publishDeploymentPolicy(
      db,
      { now: () => nowMs },
      null,
      permissionPolicyForAdmins(adminAccountIds)
    );
  await materialize();
  const { tx } = wrapMutationDb(db, env);
  await publishMembershipRules.run(
    { tx, env },
    {
      accountId: alice.actorId,
      expectedRevision: 0,
      reason: 'Preview access',
      change: { rules },
    }
  );
  const preview = (account: string) =>
    runResultQuery(
      {
        db,
        auth: { ...env, ...accountAccessIdentity(account) },
        nextCheckpoint: () => '1',
      },
      membershipRulePreviewRunner,
      { params: { accountId: alice.actorId } }
    );
  return { db, materialize, preview };
}

test('private membership history is restricted to administrators and survives policy materialization', async () => {
  const { db, materialize, preview } = await deployment();
  try {
    expect((await preview(alice.actorId)).status).toBe('denied');
    expect((await preview('bob')).status).toBe('denied');
    await materialize();
    const response = await preview(env.actorId);
    if (!('result' in response))
      throw new Error('Expected an administrative preview');
    expect(response.result.value).toMatchObject({
      revision: 1,
      settings: rules,
      history: [{ reason: 'Preview access', changedBy: env.accountId }],
    });
    expect(
      (
        await decideForActor(db, {
          identity: alice,
          key: PERMISSION.profileApplyTheme,
          nowMs,
          clientAtMs: nowMs,
        })
      ).allowed
    ).toBe(true);
  } finally {
    await db.disconnect();
  }
});

test('account erasure removes private settings, target identifiers and audit notes', async () => {
  const { db, preview } = await deployment();
  try {
    const owner = { ...env, ...alice };
    const { tx } = wrapMutationDb(db, owner);
    await PERMISSIONS_PRIVACY.withdraw({ tx, env: owner });
    await PERMISSIONS_PRIVACY.erase({ tx, env: owner });
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM permissions_rules WHERE owner_id IS NOT NULL OR settings IS NOT NULL OR id = 'account/alice'`
      )
    ).toEqual([]);
    const response = await preview(env.actorId);
    if (!('result' in response))
      throw new Error('Expected an administrative preview');
    expect(response.result.value).toMatchObject({
      revision: 0,
      settings: {},
      history: [],
    });
  } finally {
    await db.disconnect();
  }
});

test('the preview attributes a member’s play limits to the rule and their theme to membership', async () => {
  const { db, preview } = await deployment();
  try {
    const end = new Date(nowMs + 86_400_000).toISOString();
    await db.run(sql`
      INSERT INTO billing_subscriptions (id, account_id, provider, provider_subscription_id, price_key, status, current_period_end, cancel_at_period_end)
      VALUES ('sub', ${alice.actorId}, 'conformance', 'sub', 'subscription_monthly', 'active', ${end}, false)
    `);
    const response = await preview(env.actorId);
    if (!('result' in response)) throw new Error('Expected a preview');
    expect(response.result.value).toMatchObject({
      decisions: expect.arrayContaining([
        expect.objectContaining({
          action: ACTION.puzzleHintUse,
          source: 'account',
          revision: 1,
          limit: 5,
          remaining: 5,
        }),
        expect.objectContaining({
          action: PERMISSION.profileApplyTheme,
          source: 'default',
          allowed: true,
        }),
      ]),
    });
  } finally {
    await db.disconnect();
  }
});

test('the account preview explains feature and quota decisions using current usage', async () => {
  const { db, preview } = await deployment();
  try {
    const { tx } = wrapMutationDb(db, env);
    await tx.run(sql`
      INSERT INTO permissions_quota_ledger (owner_id, quota, idempotency_key, amount, consumed_at, policy_version)
      VALUES (${alice.actorId}, ${ACTION.puzzleHintUse}, 'hint-use', 2, ${env.now().toISOString()}, 'v')
    `);
    const response = await preview(env.actorId);
    if (!('result' in response)) throw new Error('Expected a preview');
    expect(response.result.value).toMatchObject({
      decisions: expect.arrayContaining([
        expect.objectContaining({
          action: PERMISSION.profileApplyTheme,
          source: 'account',
          allowed: true,
          revision: 1,
        }),
        expect.objectContaining({
          action: ACTION.puzzleHintUse,
          source: 'account',
          allowed: true,
          remaining: 3,
          limit: 5,
          expiresAtMs: Date.UTC(2100, 0, 1),
        }),
        expect.objectContaining({
          action: PERMISSION.spacesApplyTheme,
          source: 'default',
          allowed: false,
          reason: 'not_granted',
        }),
      ]),
    });
  } finally {
    await db.disconnect();
  }
});
