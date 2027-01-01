import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import {
  confirmDeletion,
  openPrivacy,
  proveAccount,
} from '@product/account-privacy-harness/privacy-actions';
import { privacyText } from '@product/account-privacy-harness/privacy-reads';
import { privacyTimePasses } from '@product/account-privacy-harness/retention-jobs';
import {
  makeSubscriptionPayment,
  pauseCancellation,
} from '@product/billing-harness/account-privacy';
import {
  openBilling,
  subscribeToOffer,
} from '@product/billing-harness/billing-actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { openHarness } from './open-billing-harness';

// regression: privacy-receipt-waits-for-deletion-permission
test('the deleted account can reopen its pending cancellation receipt', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(openBilling, 'alice');
  await s.apply(subscribeToOffer, 'alice');
  await s.apply(privacyTimePasses, 7 * 86_400_000 + 1_000);
  await s.apply(
    makeSubscriptionPayment,
    String(await s.read(signedInAccountOf, 'alice'))
  );
  await s.apply(pauseCancellation);
  await s.apply(proveAccount, 'alice');
  await s.apply(confirmDeletion, 'alice');
  await s.apply(openPrivacy, 'alice', 'receipt');
  const outcome = await s.read(
    privacyText,
    'alice',
    'privacy-cancellation-outcome'
  );
  expect(outcome).toContain('still being completed');
  expect(outcome).not.toContain('has completed');
}, 240_000);
