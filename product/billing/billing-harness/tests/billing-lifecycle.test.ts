import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { openBilling } from '@product/billing-harness/billing-actions';
import {
  subscriptionEntitlement,
  subscriptionShown,
} from '@product/billing-harness/billing-reads';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  accountIdOf,
  actorLocalSql,
} from '@product/test-world-harness/identity';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { BILLING_LIFECYCLE_PROPERTIES } from './billing-lifecycle-properties';
import {
  BILLING_PAYER,
  BILLING_SECOND_DEVICE,
  billingStimulus,
} from './billing-lifecycle-stimuli';
import { openLifecycleHarness } from './open-billing-lifecycle-harness';

async function expectSubscriptionViolation(
  s: ProductHarness,
  property: string,
  message: RegExp
) {
  const check = BILLING_LIFECYCLE_PROPERTIES.find((p) => p.name === property);
  if (!check) throw new Error('Missing subscription property ' + property);
  await expect(
    Promise.resolve(
      check.check(s, undefined, {
        name: billingStimulus.name,
        args: ['subscribe'],
      })
    )
  ).rejects.toThrow(message);
}

const verifyBrokenSubscriptions = defineAction({
  name: 'verifyBrokenSubscriptions',
  async act(s: ProductHarness) {
    const account = await accountIdOf(s, BILLING_PAYER);
    const local = actorLocalSql(s, BILLING_SECOND_DEVICE);
    if (!account || !local) throw new Error('Both devices must be signed in');
    const db = s.harness.serverSql.sqlClient;
    const at = new Date(s.session.ports.clock.now()).toISOString();
    await db.run(sql`
      INSERT INTO billing_subscriptions (
        id, account_id, provider, provider_subscription_id, status, created_at, updated_at
      ) VALUES (
        ${'extra-subscription'}, ${account}, ${'stripe'}, ${'extra-subscription'}, ${'active'}, ${at}, ${at}
      )
    `);
    try {
      await expectSubscriptionViolation(
        s,
        'billingOneLiveSubscription',
        /2 live subscriptions/
      );
    } finally {
      await db.run(
        sql`DELETE FROM billing_subscriptions WHERE billing_subscriptions.id = ${'extra-subscription'}`
      );
    }
    await db.run(
      sql`UPDATE billing_subscriptions SET deleted_at = ${at} WHERE account_id = ${account} AND deleted_at IS NULL`
    );
    try {
      await expectSubscriptionViolation(
        s,
        'billingServerAgreesWithProvider',
        /provider says/
      );
    } finally {
      await db.run(
        sql`UPDATE billing_subscriptions SET deleted_at = ${null} WHERE account_id = ${account} AND deleted_at = ${at}`
      );
    }
    await local.run(
      sql`UPDATE billing_subscriptions SET deleted_at = ${at} WHERE account_id = ${account} AND deleted_at IS NULL`
    );
    try {
      await expectSubscriptionViolation(
        s,
        'billingDevicesConverge',
        /server holds/
      );
      await expectSubscriptionViolation(
        s,
        'entitlementMatchesSubscription',
        /subscription says none/
      );
    } finally {
      await local.run(
        sql`UPDATE billing_subscriptions SET deleted_at = ${null} WHERE account_id = ${account} AND deleted_at = ${at}`
      );
    }
  },
});

test(
  'subscription checks follow a purchase and cancellation across two devices',
  async () => {
    await using s = await openLifecycleHarness({ mode: 'fast' });
    await s.apply(signInWithGoogle, BILLING_PAYER);
    await s.apply(
      signInWithGoogleAsAccount,
      BILLING_SECOND_DEVICE,
      BILLING_PAYER
    );
    await s.apply(openBilling, BILLING_SECOND_DEVICE);
    await s.apply(openBilling, BILLING_PAYER);
    await s.apply(billingStimulus, 'subscribe');
    expect(await s.read(subscriptionEntitlement, BILLING_PAYER)).toBe('active');
    expect(await s.read(subscriptionEntitlement, BILLING_SECOND_DEVICE)).toBe(
      'active'
    );
    await s.apply(verifyBrokenSubscriptions);
    await s.apply(billingStimulus, 'cancel_now');
    for (const actor of [BILLING_PAYER, BILLING_SECOND_DEVICE]) {
      expect((await s.read(subscriptionShown, actor))?.state).toBe('ended');
      expect(await s.read(subscriptionEntitlement, actor)).toBe('active');
    }
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
