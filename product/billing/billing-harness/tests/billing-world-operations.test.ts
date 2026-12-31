import { expect, test } from 'bun:test';
import { startCheckout } from '@product/billing-shared/billing-operations';
import { operationHandles } from './billing-world-operations';

test('interleaved billing steps retain the key of their own operation', async () => {
  const next = operationHandles();
  const first = next();
  const second = next();
  const keys: string[] = [];
  const effect = {
    result: startCheckout.result,
    run: async (key: string) => {
      keys.push(key);
      return { provider: 'stripe' };
    },
  };
  await second.step('checkout', effect);
  await first.step('checkout', effect);
  await second.step('checkout', effect);
  expect(first.id).not.toBe(second.id);
  expect(keys).toEqual([
    `${second.idempotencyKey}:checkout`,
    `${first.idempotencyKey}:checkout`,
    `${second.idempotencyKey}:checkout`,
  ]);
});
