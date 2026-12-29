import { assert } from '@platform/assert-shared/singleton';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { PLUS_MEMBERSHIP_OFFER } from '@product/billing-shared/plus-membership-offer';
import { Handles } from '@product/test-ids-shared/handles';
import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import {
  atTabShell,
  expectVisible,
  JOURNEY_WAIT_MS,
  tap,
} from './journey-gestures';

export async function viewBillingPlans(ui: Driver): Promise<void> {
  await atTabShell(ui);
  await openGlobalMenu(ui, Handles.globalMenuSettings, JOURNEY_WAIT_MS);
  await tap(ui, Handles.globalMenuSettings);
  await ui
    .get(Handles.settingsBilling)
    .wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
  await tap(ui, Handles.settingsBilling);
  await expectVisible(ui, Handles.billingPricing);
}

function priceText(price: {
  readonly unitAmount: number;
  readonly currency: string;
}): string {
  const format = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: price.currency.toUpperCase(),
  });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  const scale = 10 ** digits;
  assert.positive(scale, 'currency minor unit divisor must be positive');
  return format.format(price.unitAmount / scale);
}

export async function expectPlusPrices(ui: Driver): Promise<void> {
  const { subscription_monthly: monthly, subscription_yearly: yearly } =
    PLUS_MEMBERSHIP_OFFER.prices;
  const benefits = ui.get(Handles.billingBenefits);
  for (const text of [
    PLUS_MEMBERSHIP_OFFER.product.name,
    'Everyone can play and host games for free without ads.',
  ]) {
    await benefits.expect.text(text, {
      exact: false,
      timeoutMs: JOURNEY_WAIT_MS,
    });
  }
  for (const price of [monthly, yearly]) {
    await ui
      .get(Handles.billingPrice(price.key))
      .expect.text(priceText(price), {
        exact: false,
        timeoutMs: JOURNEY_WAIT_MS,
      });
  }
}
