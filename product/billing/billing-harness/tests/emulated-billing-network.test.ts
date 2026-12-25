import { expect, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNotificationGate } from '@platform/test-runtime-shared/notification-policy';
import { PLUS_MEMBERSHIP_OFFER } from '@product/billing-shared/plus-membership-offer';
import { openHarnessBillingProviders } from '@product/test-world-harness/billing';

const NOW = Date.parse('2026-06-01T00:00:00Z');

test('an emulated payment provider tells the server in memory and nobody else', async () => {
  const outside = spyOn(globalThis, 'fetch');
  const told: Request[] = [];
  const { clock, timers } = createHarnessClock({ startMs: NOW });
  const notifications = createNotificationGate({ timers });
  const providers = present(
    await openHarnessBillingProviders({
      offer: PLUS_MEMBERSHIP_OFFER,
      clock,
      timers,
      toApi: () => (input, init) => {
        told.push(new Request(input, init));
        return Promise.resolve(new Response(null, { status: 200 }));
      },
      notifications,
    }),
    'an offer opens a payment provider'
  );
  try {
    const { stripe } = providers.checkout();
    const { id: customer } = await stripe.customers.create({
      email: 'ada@example.com',
    });
    const [price] = (await stripe.prices.list({ type: 'recurring' })).data;
    await stripe.subscriptions.create({
      customer,
      items: [{ price: present(price, 'a price of the offer').id }],
      trial_period_days: 7,
    });
    clock.advance(1);
    await providers.settled();
    expect(told.map(({ method }) => method)).toContain('POST');
    expect(outside).not.toHaveBeenCalled();
  } finally {
    outside.mockRestore();
    notifications.dispose();
    await providers.dispose();
  }
});
