import { expect, test } from 'bun:test';
import { PADDLE_MEMBERSHIP_PROVIDER } from '@pkgs/billing-paddle-shared-ts/provider-module';
import { PaddleSecretKeys } from '@pkgs/billing-paddle-shared-ts/secret-keys';
import { CONTRACT_OFFER } from '@pkgs/billing-root-shared-ts/contract-fixtures';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';

function setUp(apiKey: string | null) {
  const created: string[] = [];
  const result = PADDLE_MEMBERSHIP_PROVIDER.reconcile?.({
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
