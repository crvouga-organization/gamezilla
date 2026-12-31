import { expect, test } from 'bun:test';
import { BILLING_SUB } from '@product/billing-shared/sub';

test('sharing why a subscription ended is one of the changes of billing', async () => {
  const names = (await BILLING_SUB.mutations()).map(
    (mutation) => mutation.name
  );
  expect(names).toContain('shareCancellationFeedback');
  expect(new Set(names).size).toBe(names.length);
});
