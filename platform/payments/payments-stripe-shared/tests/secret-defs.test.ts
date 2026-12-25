import { expect, test } from 'bun:test';
import type { SubscriptionProviderFetch } from '@platform/payments-shared/provider-module';
import { billingStripeSecretDefs } from '@platform/payments-stripe-shared/secret-defs';
import { StripeSecretKeys } from '@platform/payments-stripe-shared/secret-keys';

async function validate(
  name: string,
  secretValue: string,
  fetch: SubscriptionProviderFetch = async () => {
    throw new Error('Unexpected Stripe API call');
  }
) {
  const key = billingStripeSecretDefs.find((def) => def.name === name);
  if (!key) throw new Error(`Missing definition for ${name}`);
  await key.validate({ secretValue, fetch });
}

test('only the Stripe API key and webhook secret are sent to the API worker', () => {
  expect(
    billingStripeSecretDefs
      .filter((def) => def.pushToApiWorker)
      .map((def) => def.name)
      .sort()
  ).toEqual([StripeSecretKeys.secretKey, StripeSecretKeys.webhookSecret]);
});

test('Stripe validates a trimmed secret key with a read-only product request', async () => {
  const requests: Request[] = [];
  await validate(
    StripeSecretKeys.secretKey,
    ' sk_test_fixture ',
    async (input, init) => {
      requests.push(new Request(input, init));
      return Response.json({ data: [] });
    }
  );
  expect(requests).toHaveLength(1);
  expect(requests[0]?.method).toBe('GET');
  expect(requests[0]?.url).toBe('https://api.stripe.com/v1/products?limit=1');
  expect(requests[0]?.headers.get('authorization')).toBe(
    'Bearer sk_test_fixture'
  );
});

test('a rejected key and an unreachable Stripe API have distinct errors', async () => {
  const { secretKey } = StripeSecretKeys;
  await expect(
    validate(secretKey, 'sk_live_fixture', async () =>
      Response.json({}, { status: 401 })
    )
  ).rejects.toThrow('Stripe API returned HTTP 401');
  await expect(
    validate(secretKey, 'sk_live_fixture', async () => {
      throw new Error('offline');
    })
  ).rejects.toThrow('Stripe unreachable: offline');
});

test('Stripe checks key types locally and keeps secret keys out of public fields', async () => {
  const { secretKey, publishableKey, webhookSecret } = StripeSecretKeys;
  await validate(publishableKey, ' pk_test_fixture ');
  await validate(publishableKey, 'pk_live_fixture');
  await validate(webhookSecret, ' whsec_fixture ');
  await expect(validate(secretKey, ' ')).rejects.toThrow('must be non-empty');
  await expect(validate(secretKey, 'pk_test_fixture')).rejects.toThrow(
    'Must start with sk_live_ or sk_test_'
  );
  await expect(validate(publishableKey, 'sk_test_fixture')).rejects.toThrow(
    'Must start with pk_live_ or pk_test_'
  );
  await expect(validate(webhookSecret, 'sk_test_fixture')).rejects.toThrow(
    'Must start with whsec_'
  );
});
