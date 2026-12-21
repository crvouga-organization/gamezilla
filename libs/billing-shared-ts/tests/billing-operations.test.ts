import { describe, expect, test } from 'bun:test';
import {
  BILLING_OPERATION_REJECTIONS,
  BILLING_OPERATIONS,
  BILLING_SERIAL_KEY,
  confirmCheckoutReturn,
  openBillingPortal,
  refreshMembership,
  startCheckout,
} from '@libs/billing-shared-ts/billing-operations';
import { CustomerLinks } from '@libs/billing-shared-ts/customer-links';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';

describe('billing operations schemas and serialization', () => {
  test('validates checkout and portal return URLs and optional pricing fields', async () => {
    const okCheckout = await startCheckout.args['~standard'].validate({
      returnUrl: 'https://app.test/more/billing',
      priceKey: 'subscription_monthly',
      currency: 'usd',
      promotionCode: 'LAUNCH20',
    });
    expect('issues' in okCheckout).toBe(false);

    const okPortal = await openBillingPortal.args['~standard'].validate({
      returnUrl: 'http://localhost:3000/more/billing',
    });
    expect('issues' in okPortal).toBe(false);

    const badProtocol = await startCheckout.args['~standard'].validate({
      returnUrl: 'javascript:alert(1)',
    });
    expect('issues' in badProtocol).toBe(true);

    const badCurrency = await startCheckout.args['~standard'].validate({
      returnUrl: 'https://app.test/more/billing',
      currency: 'USD',
    });
    expect('issues' in badCurrency).toBe(true);
  });

  test('exports expected operations, rejection codes, and membership serial keys', () => {
    expect(BILLING_OPERATIONS.map((op) => op.name)).toEqual([
      'startCheckout',
      'openBillingPortal',
      'confirmCheckoutReturn',
      'refreshMembership',
    ]);
    expect(BILLING_OPERATION_REJECTIONS.hasMembership).toBe('has_membership');
    const serialized = [
      startCheckout.serializeBy?.({ returnUrl: 'https://app.test/billing' }),
      confirmCheckoutReturn.serializeBy?.({ sessionId: 'cs_1' }),
      refreshMembership.serializeBy?.({}),
    ];
    expect(serialized).toEqual([
      BILLING_SERIAL_KEY,
      BILLING_SERIAL_KEY,
      BILLING_SERIAL_KEY,
    ]);
  });

  test('CustomerLinks.link throws when neither account nor customer row exists after insert', async () => {
    const emptyTx: SqlTx = {
      query: () => Promise.resolve([]),
      run: () => Promise.resolve({ changes: 0, lastInsertRowid: 0 }),
    };
    const links = new CustomerLinks(emptyTx);
    await expect(
      links.link({
        accountId: 'alice',
        provider: 'stripe',
        customerId: 'cus_missing',
        now: () => 1_700_000_000_000,
        createId: () => 'id-missing',
      })
    ).rejects.toThrow('customer link missing after insert');
  });
});
