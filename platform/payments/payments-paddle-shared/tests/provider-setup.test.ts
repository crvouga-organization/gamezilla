import { expect, test } from 'bun:test';
import { PADDLE_SUBSCRIPTION_PROVIDER } from '@platform/payments-paddle-shared/provider-module';
import { PaddleSecretKeys } from '@platform/payments-paddle-shared/secret-keys';
import { CONTRACT_OFFER } from '@platform/payments-shared/contract-fixtures';
import { createNoopLogger } from '@platform/logger-shared/logger';

function setUp(apiKey: string | null) {
  const created: string[] = [];
  const result = PADDLE_SUBSCRIPTION_PROVIDER.reconcile?.({
    readSecret: async (name) =>
      name === PaddleSecretKeys.apiKey ? apiKey : null,
    offer: CONTRACT_OFFER,
    now: () => 0,
    callbackUrl: 'https://api.test/api/billing/callback/paddle',
    log: createNoopLogger(),
    fetch: async (input, init) => {
      const request = new Request(input, init);
      if (request.method === 'GET') return Response.json({ data: [] });
      const { pathname } = new URL(request.url);
      created.push(pathname);
      const body: unknown = await request.json();
      return Response.json({
        data: Object.assign({ id: `new_${created.length}` }, body),
      });
    },
  });
  return { created, result };
}

test('setting up Paddle creates the product, every price and the callback', async () => {
  const { created, result } = setUp('pdl_sdbx_apikey_fixture');
  const prices = Object.keys(CONTRACT_OFFER.prices).length;
  expect(await result).toMatchObject({
    productId: 'new_1',
    prices,
    notificationSettingId: `new_${prices + 2}`,
  });
  expect(created).toEqual([
    '/products',
    ...Array.from({ length: prices }, () => '/prices'),
    '/notification-settings',
  ]);
});

test('without a Paddle key nothing is set up', async () => {
  const { created, result } = setUp(null);
  expect(await result).toBeNull();
  expect(created).toEqual([]);
});

test('Paddle billing opens only when its key is stored', async () => {
  const open = (apiKey: string | null) =>
    PADDLE_SUBSCRIPTION_PROVIDER.create({
      readSecret: async (name) =>
        name === PaddleSecretKeys.apiKey ? apiKey : null,
      offer: CONTRACT_OFFER,
      now: () => 0,
      fetch: async () => Response.json({ data: [] }),
    });
  expect(await open(null)).toBeNull();
  expect((await open('pdl_sdbx_apikey_fixture'))?.provider).toBe('paddle');
});

async function check(name: string, secretValue: string, status = 200) {
  const asked: string[] = [];
  const secret = PADDLE_SUBSCRIPTION_PROVIDER.secrets.find(
    (candidate) => candidate.name === name
  );
  if (secret === undefined) throw new Error(`no secret named ${name}`);
  const problem = await Promise.resolve()
    .then(() =>
      secret.validate({
        secretValue,
        fetch: async (input) => {
          if (status === 0) throw new Error('no network');
          asked.push(new URL(new Request(input).url).host);
          return Response.json({}, { status });
        },
      })
    )
    .then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : 'unknown')
    );
  return { asked, problem };
}

test('a Paddle key is tried against the site it belongs to', async () => {
  const { apiKey } = PaddleSecretKeys;
  expect(await check(apiKey, ' pdl_sdbx_apikey_a ')).toEqual({
    asked: ['sandbox-api.paddle.com'],
    problem: null,
  });
  expect(await check(apiKey, 'pdl_live_apikey_a')).toEqual({
    asked: ['api.paddle.com'],
    problem: null,
  });
  expect((await check(apiKey, 'pdl_live_apikey_a', 403)).problem).toBe(
    'Paddle API returned HTTP 403'
  );
  expect((await check(apiKey, 'pdl_live_apikey_a', 0)).problem).toBe(
    'Paddle unreachable: no network'
  );
  expect((await check(apiKey, 'sk_test_a')).problem).toStartWith(
    'Must be a Paddle API key'
  );
  expect((await check(apiKey, ' ')).problem).toBe(
    'PADDLE_API_KEY must be non-empty'
  );
});

test('the callback secret and checkout link are checked before they are stored', async () => {
  const { webhookSecret, checkoutUrl } = PaddleSecretKeys;
  expect((await check(webhookSecret, 'pdl_ntfset_a')).problem).toBeNull();
  expect((await check(webhookSecret, 'whsec_a')).problem).toBe(
    'Must start with pdl_ntfset_'
  );
  expect(
    (await check(checkoutUrl, 'https://pay.paddle.io/hsc_a')).problem
  ).toBeNull();
  expect((await check(checkoutUrl, 'hsc_a')).problem).toBe(
    'Must be an absolute URL'
  );
  expect((await check(checkoutUrl, 'http://pay.paddle.io/hsc_a')).problem).toBe(
    'Must be an https URL'
  );
});
