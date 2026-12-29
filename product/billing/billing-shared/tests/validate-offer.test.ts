import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type {
  CancellationReason,
  SubscriptionOffer,
} from '@platform/payments-shared/offer';
import { PLUS_MEMBERSHIP_OFFER } from '@product/billing-shared/plus-membership-offer';
import { validatePlusMembershipOffer } from '@product/billing-shared/validate-offer';
import {
  MEMBERSHIP_NAME,
  PRODUCT_NAME,
} from '@product/product-identity-shared/product-identity';

type Draft = {
  product: { catalogProductId: string; name: string; description: string };
  prices: Record<
    string,
    {
      key: string;
      catalogPriceId: string;
      unitAmount: number;
      currency: string;
      interval: 'month' | 'year';
      trialPeriodDays?: number;
      currencyOptions: Record<string, { unitAmount: number }>;
    }
  >;
  defaultPriceKey: string;
  switchablePriceKeys: readonly string[];
  portal: {
    defaultReturnUrlPath: string;
    businessProfileHeadline: string;
    cancellationReasons: readonly CancellationReason[];
  };
  callbackPath: string;
  callbackDescription: string;
};

function offer(patch: (draft: Draft) => void): SubscriptionOffer {
  const draft: Draft = structuredClone(PLUS_MEMBERSHIP_OFFER);
  patch(draft);
  return draft;
}

test('the shipped offer is sound', () => {
  expect(validatePlusMembershipOffer(PLUS_MEMBERSHIP_OFFER)).toEqual([]);
});

test('membership branding keeps the original catalog, price versions and trial terms', () => {
  const { product, portal, prices } = PLUS_MEMBERSHIP_OFFER;
  expect(product.catalogProductId).toBe('subscription');
  expect(PLUS_MEMBERSHIP_OFFER.callbackDescription).toBe(
    `${PRODUCT_NAME} plus membership projection`
  );
  expect(product.name).toBe(MEMBERSHIP_NAME);
  expect(portal.businessProfileHeadline).toBe(
    `${PRODUCT_NAME} ${MEMBERSHIP_NAME}`
  );
  expect(product.description).not.toMatch(/unlimited|servers/i);
  for (const [key, unitAmount] of [
    ['subscription_monthly', 700],
    ['subscription_yearly', 6000],
  ] as const) {
    expect(prices[key]).toMatchObject({
      key,
      catalogPriceId: key,
      unitAmount,
      currency: 'usd',
      version: '2026-12',
      trialPeriodDays: 7,
      taxBehavior: 'exclusive',
      migrationPolicy: 'keep_existing',
    });
  }
});

describe('things that would produce a broken provider catalogue', () => {
  test('a default price that is not on the menu', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        d.defaultPriceKey = 'nope';
      })
    );
    expect(problems.join('\n')).toContain("defaultPriceKey: 'nope'");
  });

  test('a switchable key that is not a declared price', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        d.switchablePriceKeys = [...d.switchablePriceKeys, 'ghost'];
      })
    );
    expect(problems.join('\n')).toContain("'ghost' is not a declared price");
  });

  test('a default nobody can switch back to', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        d.switchablePriceKeys = ['subscription_yearly'];
      })
    );
    expect(problems.join('\n')).toContain('must include the default');
  });

  test('two prices sharing one provider lookup key', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        present(
          d.prices['subscription_yearly'],
          "d.prices['subscription_yearly']"
        ).catalogPriceId = 'subscription_monthly';
      })
    );
    expect(problems.join('\n')).toContain('is already used by');
  });
});

describe('things that would produce a broken provider catalogue: prices', () => {
  test('a price stored under a key it does not claim', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        present(
          d.prices['subscription_monthly'],
          "d.prices['subscription_monthly']"
        ).key = 'something_else';
      })
    );
    expect(problems.join('\n')).toContain('but it is stored under');
  });

  test('an amount that is not positive minor units', () => {
    for (const bad of [0, -700, 7.5]) {
      const problems = validatePlusMembershipOffer(
        offer((d) => {
          present(
            d.prices['subscription_monthly'],
            "d.prices['subscription_monthly']"
          ).unitAmount = bad;
        })
      );
      expect(problems.join('\n')).toContain('positive integer in minor units');
    }
  });

  test('a currency override repeating the price currency', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        present(
          d.prices['subscription_monthly'],
          "d.prices['subscription_monthly']"
        ).currencyOptions['usd'] = {
          unitAmount: 800,
        };
      })
    );
    expect(problems.join('\n')).toContain("repeats the price's own currency");
  });

  test('a malformed currency code', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        present(
          d.prices['subscription_monthly'],
          "d.prices['subscription_monthly']"
        ).currency = 'USD';
      })
    );
    expect(problems.join('\n')).toContain('lowercase ISO code');
  });
});

describe('things that would produce a broken provider catalogue: callbacks and portal', () => {
  test('an origin where a path belongs', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        d.callbackPath = 'https://api.example.com/api/billing/callback';
      })
    );
    expect(problems.join('\n')).toContain('must be an absolute path');
  });

  test('a portal with no cancellation reasons', () => {
    const problems = validatePlusMembershipOffer(
      offer((d) => {
        d.portal.cancellationReasons = ['other', 'other'];
      })
    );
    expect(problems.join('\n')).toContain('listed twice');
  });
});

test('catalogue validation reports invalid product, trial and alternative currency details together', () => {
  const problems = validatePlusMembershipOffer(
    offer((d) => {
      d.product.catalogProductId = '';
      const monthly = present(
        d.prices['subscription_monthly'],
        'monthly price'
      );
      monthly.trialPeriodDays = 3.5;
      monthly.currencyOptions['EUR'] = { unitAmount: 0 };
    })
  );
  expect(problems).toHaveLength(4);
  expect(problems.join('\n')).toContain('product.catalogProductId');
  expect(problems.join('\n')).toContain('trialPeriodDays');
  expect(problems.join('\n')).toContain("'EUR' is not a lowercase ISO code");
  expect(problems.join('\n')).toContain('currencyOptions.EUR: unitAmount');
});
