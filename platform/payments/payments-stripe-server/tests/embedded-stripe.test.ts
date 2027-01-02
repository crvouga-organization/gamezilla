import { expect, test } from 'bun:test';
import { CONTRACT_OFFER } from '@platform/payments-shared/contract-fixtures';
import {
  type CapturedStripeWebhook,
  createEmbeddedStripeHost,
  deriveEmbeddedStripeCredentials,
  EMBEDDED_STRIPE_PATH_PREFIX,
  EMBEDDED_STRIPE_PROVIDER_ID,
  isAllowedHostedStripePath,
  pruneEmbeddedStripeSnapshot,
} from '@platform/payments-stripe-server/embedded-stripe';

const API_ORIGIN = 'https://api.example.test';
const RETURN_URL = 'https://web.example.test/more/billing';

function memoryStore() {
  let stored: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  return {
    readRaw: () => stored,
    withLock<T>(
      run: (io: {
        read: () => Promise<string | null>;
        write: (serialized: string) => Promise<void>;
      }) => Promise<T>
    ): Promise<T> {
      const next = queue.then(() =>
        run({
          read: async () => stored,
          write: async (serialized) => {
            stored = serialized;
          },
        })
      );
      queue = next.catch(() => undefined);
      return next;
    },
  };
}

async function submitHostedCheckout(
  host: ReturnType<typeof createEmbeddedStripeHost>,
  checkoutUrl: string
): Promise<string> {
  const paid = await host.handleHostedRequest(
    new Request(checkoutUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        card: '4242424242424242',
        exp: '12 / 34',
        cvc: '123',
        zip: '94107',
      }).toString(),
    })
  );
  expect(paid.status).toBe(302);
  const returnUrl = new URL(paid.headers.get('location') ?? '');
  expect(returnUrl.searchParams.get('checkout')).toBe('paid');
  const sessionId = returnUrl.searchParams.get('session_id') ?? '';
  expect(sessionId).toStartWith('cs_');
  return sessionId;
}

async function verifyWebhookAndPortal(
  host: ReturnType<typeof createEmbeddedStripeHost>,
  subWebhook: CapturedStripeWebhook,
  sessionId: string,
  customerId: string
): Promise<void> {
  const verified = await host.billing.readCallback({
    headers: new Headers(subWebhook.headers),
    rawBody: subWebhook.rawBody,
  });
  expect(verified.kind).toBe('subscription');
  const confirmed = await host.billing.readPaidCheckout(sessionId);
  expect(confirmed?.accountId).toBe('acc-syn-1');
  expect(confirmed?.change.provider).toBe(EMBEDDED_STRIPE_PROVIDER_ID);

  const portal = await host.billing.openPortal({
    accountId: 'acc-syn-1',
    customerId,
    returnUrl: RETURN_URL,
  });
  const portalPage = await host.handleHostedRequest(
    new Request(portal.url, { method: 'GET' })
  );
  expect(portalPage.status).toBe(200);
  expect(await portalPage.text()).toContain('stripe-mock-portal-return');
}

test('embedded Stripe host persists checkout, payment, webhooks, and portal across isolates', async () => {
  const store = memoryStore();
  const credentials = deriveEmbeddedStripeCredentials(
    'fixture-master-secret-0123456789'
  );
  expect(credentials.secretKey.startsWith('sk_test_em_')).toBe(true);
  expect(credentials.webhookSecret.startsWith('whsec_em_')).toBe(true);

  const webhooks: CapturedStripeWebhook[] = [];
  const now = () => Date.parse('2026-10-01T12:00:00.000Z');
  const makeHost = () =>
    createEmbeddedStripeHost({
      apiOrigin: API_ORIGIN,
      offer: CONTRACT_OFFER,
      credentials,
      store,
      now,
      deliverWebhook: async (webhook) => {
        webhooks.push(webhook);
      },
    });

  const started = await makeHost().billing.startCheckout({
    accountId: 'acc-syn-1',
    customerId: null,
    email: 'syn@example.invalid',
    returnUrl: RETURN_URL,
    priceKey: CONTRACT_OFFER.defaultPriceKey,
    trialEligible: true,
  });
  expect(started.kind).toBe('checkout');
  if (started.kind !== 'checkout') throw new Error('expected checkout');
  expect(started.url).toStartWith(
    `${API_ORIGIN}${EMBEDDED_STRIPE_PATH_PREFIX}/c/pay/`
  );

  const checkoutPage = await makeHost().handleHostedRequest(
    new Request(started.url, { method: 'GET' })
  );
  expect(checkoutPage.status).toBe(200);
  expect(checkoutPage.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  expect(await checkoutPage.text()).toContain('stripe-mock-card');

  const sessionId = await submitHostedCheckout(makeHost(), started.url);
  const subWebhook = webhooks.find((entry) => {
    const body: unknown = JSON.parse(entry.rawBody);
    return (
      typeof body === 'object' &&
      body !== null &&
      Reflect.get(body, 'type') === 'customer.subscription.created'
    );
  });
  if (subWebhook === undefined) throw new Error('missing webhook');
  expect(subWebhook.url).toBe(
    `${API_ORIGIN}/api/billing/callback/${EMBEDDED_STRIPE_PROVIDER_ID}`
  );
  await verifyWebhookAndPortal(
    makeHost(),
    subWebhook,
    sessionId,
    started.customerId
  );
});

test('embedded Stripe host blocks Stripe API, admin, and traversal routes', async () => {
  const store = memoryStore();
  const host = createEmbeddedStripeHost({
    apiOrigin: API_ORIGIN,
    offer: CONTRACT_OFFER,
    credentials: deriveEmbeddedStripeCredentials('secret-2'),
    store,
    now: () => Date.parse('2026-10-01T12:00:00.000Z'),
    deliverWebhook: async () => undefined,
  });
  for (const badPath of [
    '/v1/customers',
    '/__admin/health',
    '/__admin/accounts',
    '/c/pay/../../v1/customers',
    '/c/pay/cs_1%2f..',
    '/p/session/',
  ]) {
    expect(isAllowedHostedStripePath(badPath)).toBe(false);
    const res = await host.handleHostedRequest(
      new Request(`${API_ORIGIN}${EMBEDDED_STRIPE_PATH_PREFIX}${badPath}`)
    );
    expect(res.status).toBe(404);
  }
  expect(store.readRaw()).toBeNull();
});

test('embedded Stripe snapshot pruning keeps catalog records and drops stale events', () => {
  const nowMs = Date.parse('2026-10-10T00:00:00.000Z');
  const oldS = Math.floor(nowMs / 1000) - 48 * 3600;
  const recentS = Math.floor(nowMs / 1000) - 60;
  const records = [
    { collection: 'acct:products', id: 'prod_1', value: { created: oldS } },
    { collection: 'acct:prices', id: 'price_1', value: { created: oldS } },
    {
      collection: 'acct:customers',
      id: 'cus_recent',
      value: { customer: { created: recentS } },
    },
  ];
  for (let i = 0; i < 420; i += 1) {
    records.push({
      collection: 'acct:events',
      id: `evt_${String(i)}`,
      value: { created: oldS },
    });
  }
  const pruned = pruneEmbeddedStripeSnapshot(
    { format: 'emulates.snapshot/v1', records },
    nowMs
  );
  expect(pruned.records.map((entry) => entry.id).sort()).toEqual([
    'cus_recent',
    'price_1',
    'prod_1',
  ]);
});
