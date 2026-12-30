import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import { SUPPRESS_EVERY_NOTIFICATION } from '@platform/test-runtime-shared/notification-policy';
import {
  openBilling,
  subscribeToOffer,
} from '@product/billing-harness/billing-actions';
import { subscriptionEntitlement } from '@product/billing-harness/billing-reads';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { setNotificationPolicy } from '@product/test-world-harness/notification-actions';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';
import { openHarness } from './open-billing-harness';

test(
  'a person who subscribes while every notification is suppressed still gets their subscription',
  async () => {
    await using s = await openHarness();
    await s.apply(setNotificationPolicy, SUPPRESS_EVERY_NOTIFICATION);
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(openBilling, 'alice');
    await s.apply(subscribeToOffer, 'alice');
    expect(await s.read(subscriptionEntitlement, 'alice')).toBe('active');
    const tally = await s.read((world) => world.harness.notifications.tally());
    expect(tally.suppressed).toBeGreaterThan(0);
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
