import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { openBilling } from '@product/billing-harness/billing-actions';
import { subscriptionShown } from '@product/billing-harness/billing-reads';
import { billingSummary } from '@product/billing-shared/billing-summary-query';
import { PREVIOUS_SUBSCRIPTION_KEY } from '@product/billing-shared/durable-billing-ids';
import { closeApp, partition } from '@product/test-world-harness/actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { openHarness } from './open-billing-harness';

async function holdTheAnswerOfTheVersionBefore(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  const device = present(
    s.harness.clientSql(actorId),
    'the stored data of a device'
  ).sqlClient;
  const answer = {
    confirmedBy: 'materialized',
    [PREVIOUS_SUBSCRIPTION_KEY]: null,
  };
  const { changes } = await device.run(sql`
    UPDATE sync_engine_query_snapshots
    SET value = ${JSON.stringify(answer)}
    WHERE query_name = ${billingSummary.name} AND state = 'present'
  `);
  expect(changes).toBe(1);
}

test(
  'billing opens offline on a device that last asked before the update',
  async () => {
    // regression: billing-crash-on-answer-from-before-the-update
    await using s = await openHarness();
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(openBilling, 'alice');
    await s.apply(closeApp, 'alice');
    await s.read(holdTheAnswerOfTheVersionBefore, 'alice');
    await s.apply(partition, 'alice');
    await s.apply(openBilling, 'alice');
    expect((await s.read(subscriptionShown, 'alice'))?.state).toBe('none');
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
