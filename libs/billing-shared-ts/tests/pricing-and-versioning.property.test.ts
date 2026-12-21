import { describe, expect, test } from 'bun:test';
import { mySubscription } from '@libs/billing-shared-ts/my-subscription-query';
import { PLUS_MEMBERSHIP_OFFER } from '@libs/billing-shared-ts/plus-membership-offer';
import { validatePlusMembershipOffer } from '@libs/billing-shared-ts/validate-offer';
import { ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT } from '@libs/permissions-shared-ts/read-access';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  CancellationReason,
  PlusMembershipOffer,
  PriceMigrationPolicy,
  TaxBehavior,
} from '@pkgs/billing-root-shared-ts/offer';
import {
  computeSavingsPercent,
  currencyMinorUnitExponent,
  matchesOfferPriceHandle,
  resolveOfferPrice,
} from '@pkgs/billing-root-shared-ts/regional-pricing';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';

type MutablePrice = {
  key: string;
  catalogPriceId: string;
  unitAmount: number;
  currency: string;
  interval: 'month' | 'year';
  trialPeriodDays?: number;
  version?: string;
  effectiveFrom?: string;
  legacyCatalogPriceIds?: readonly string[];
  taxBehavior?: TaxBehavior;
  migrationPolicy?: PriceMigrationPolicy;
  currencyOptions: Record<string, { unitAmount: number }>;
};

type MutableOffer = {
  product: { catalogProductId: string; name: string; description: string };
  prices: Record<string, MutablePrice>;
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

function cloneOffer(
  patch?: (draft: MutableOffer) => void
): PlusMembershipOffer {
  const draft: MutableOffer = structuredClone(PLUS_MEMBERSHIP_OFFER);
  if (patch) patch(draft);
  return draft;
}

const REGIONAL_CURRENCIES = Object.keys(
  PLUS_MEMBERSHIP_OFFER.prices.subscription_monthly.currencyOptions
);

function withBasePrices(
  newMonthly: number,
  yearlyMultiplier: number
): PlusMembershipOffer {
  return cloneOffer((d) => {
    const m = present(d.prices['subscription_monthly'], 'monthly');
    const y = present(d.prices['subscription_yearly'], 'yearly');
    m.unitAmount = newMonthly;
    y.unitAmount = newMonthly * yearlyMultiplier;
    m.version = '2027-01';
    y.version = '2027-01';
  });
}

function withSingleRegionPrice(
  currency: string,
  nextMonthly: number,
  multiplier: number
): PlusMembershipOffer {
  return cloneOffer((d) => {
    const m = present(d.prices['subscription_monthly'], 'monthly');
    const y = present(d.prices['subscription_yearly'], 'yearly');
    m.currencyOptions[currency] = { unitAmount: nextMonthly };
    y.currencyOptions[currency] = { unitAmount: nextMonthly * multiplier };
  });
}

function withIndependentUpdate(
  updateMonthlyOnly: boolean,
  nextMonthly: number,
  nextYearly: number
): PlusMembershipOffer {
  return cloneOffer((d) => {
    if (updateMonthlyOnly) {
      const m = present(d.prices['subscription_monthly'], 'monthly');
      m.unitAmount = nextMonthly;
      m.version = '2027-02-monthly';
    } else {
      const y = present(d.prices['subscription_yearly'], 'yearly');
      y.unitAmount = nextYearly;
      y.version = '2027-02-yearly';
    }
  });
}

function withEffectiveFrom(iso: string): PlusMembershipOffer {
  return cloneOffer((d) => {
    present(d.prices['subscription_monthly'], 'monthly').effectiveFrom = iso;
  });
}

function withRegionScaleError(
  currency: string,
  target: 'subscription_monthly' | 'subscription_yearly',
  factor: number
): PlusMembershipOffer {
  return cloneOffer((d) => {
    const spec = present(d.prices[target], target);
    const opt = present(spec.currencyOptions[currency], currency);
    spec.currencyOptions[currency] = { unitAmount: opt.unitAmount * factor };
  });
}

describe('shipped PLUS_MEMBERSHIP_OFFER invariants', () => {
  test('validatePlusMembershipOffer(PLUS_MEMBERSHIP_OFFER) returns []', () => {
    expect(validatePlusMembershipOffer(PLUS_MEMBERSHIP_OFFER)).toEqual([]);
  });

  test('every monthly currency option has a matching yearly option with positive savings and valid minor-unit scaling', () => {
    const monthly = PLUS_MEMBERSHIP_OFFER.prices.subscription_monthly;
    const yearly = PLUS_MEMBERSHIP_OFFER.prices.subscription_yearly;
    const monthlyKeys = Object.keys(monthly.currencyOptions).sort();
    const yearlyKeys = Object.keys(yearly.currencyOptions).sort();
    expect(yearlyKeys).toEqual(monthlyKeys);

    const baseSavings = computeSavingsPercent(
      monthly.unitAmount,
      yearly.unitAmount
    );
    expect(baseSavings ?? 0).toBeGreaterThan(0);
    expect(baseSavings ?? 0).toBeLessThan(100);

    for (const currency of monthlyKeys) {
      const mResolved = resolveOfferPrice(monthly, currency);
      const yResolved = resolveOfferPrice(yearly, currency);
      expect(mResolved.currency).toBe(currency);
      expect(yResolved.currency).toBe(currency);
      expect(mResolved.exponent).toBe(currencyMinorUnitExponent(currency));
      expect(yResolved.exponent).toBe(currencyMinorUnitExponent(currency));
      expect(yResolved.unitAmount).toBeGreaterThan(mResolved.unitAmount);
      expect(yResolved.unitAmount).toBeLessThan(mResolved.unitAmount * 12);
      const savings = computeSavingsPercent(
        mResolved.unitAmount,
        yResolved.unitAmount
      );
      expect(savings ?? 0).toBeGreaterThanOrEqual(5);
      expect(savings ?? 0).toBeLessThan(60);
    }
  });
});

describe('pricing changes: increases and decreases', () => {
  test('property: valid price increases and decreases pass validation', () => {
    assertProperty(
      'valid price increases and decreases',
      fc.property(
        fc.integer({ min: 100, max: 50_000 }),
        fc.integer({ min: 2, max: 11 }),
        (newMonthly, yearlyMultiplier) => {
          const updated = withBasePrices(newMonthly, yearlyMultiplier);
          expect(validatePlusMembershipOffer(updated)).toEqual([]);
        }
      ),
      { seed: 20_261_301, numRuns: 200 }
    );
  });
});

describe('pricing changes: regional and independent updates', () => {
  test('property: single-region updates pass validation without mutating other regions', () => {
    assertProperty(
      'single-region price updates',
      fc.property(
        fc.constantFrom(...REGIONAL_CURRENCIES),
        fc.integer({ min: 100, max: 1_000_000 }),
        fc.integer({ min: 2, max: 11 }),
        (currency, nextMonthly, multiplier) => {
          const updated = withSingleRegionPrice(
            currency,
            nextMonthly,
            multiplier
          );
          expect(validatePlusMembershipOffer(updated)).toEqual([]);
          const updatedMonthly = present(
            updated.prices['subscription_monthly'],
            'monthly'
          );
          expect(resolveOfferPrice(updatedMonthly, currency).unitAmount).toBe(
            nextMonthly
          );
          for (const other of REGIONAL_CURRENCIES) {
            if (other === currency) continue;
            expect(resolveOfferPrice(updatedMonthly, other).unitAmount).toBe(
              resolveOfferPrice(
                PLUS_MEMBERSHIP_OFFER.prices.subscription_monthly,
                other
              ).unitAmount
            );
          }
        }
      ),
      { seed: 20_261_302, numRuns: 200 }
    );
  });

  test('property: independent monthly and yearly updates stay valid within (1x, 12x]', () => {
    assertProperty(
      'independent monthly or yearly update',
      fc.property(
        fc.boolean(),
        fc.integer({ min: 550, max: 900 }),
        fc.integer({ min: 5_000, max: 8_400 }),
        (updateMonthlyOnly, nextMonthly, nextYearly) => {
          const updated = withIndependentUpdate(
            updateMonthlyOnly,
            nextMonthly,
            nextYearly
          );
          expect(validatePlusMembershipOffer(updated)).toEqual([]);
        }
      ),
      { seed: 20_261_303, numRuns: 200 }
    );
  });
});

describe('pricing versioning: effectiveFrom and rollback', () => {
  test('property: scheduled effectiveFrom accepts valid ISO timestamps and rejects malformed ones', () => {
    assertProperty(
      'scheduled effectiveFrom validation',
      fc.property(
        fc.integer({
          min: Date.parse('2026-01-01T00:00:00Z'),
          max: Date.parse('2030-12-31T23:59:59Z'),
        }),
        (ts) => {
          const valid = withEffectiveFrom(new Date(ts).toISOString());
          expect(validatePlusMembershipOffer(valid)).toEqual([]);
        }
      ),
      { seed: 20_261_304, numRuns: 100 }
    );

    for (const bad of ['', 'not-a-date', '2026-13-45T00:00:00Z']) {
      expect(
        validatePlusMembershipOffer(withEffectiveFrom(bad)).join('\n')
      ).toContain('effectiveFrom');
    }
  });

  test('property: 100x minor-unit pricing errors are caught immediately and rollback restores valid state', () => {
    assertProperty(
      '100x minor-unit error detection and rollback',
      fc.property(fc.constantFrom(...REGIONAL_CURRENCIES), (currency) => {
        const baseline = cloneOffer();
        expect(validatePlusMembershipOffer(baseline)).toEqual([]);

        const inflatedYearly = withRegionScaleError(
          currency,
          'subscription_yearly',
          100
        );
        expect(
          validatePlusMembershipOffer(inflatedYearly).join('\n')
        ).toContain('exceeds 12x monthly');

        const inflatedMonthly = withRegionScaleError(
          currency,
          'subscription_monthly',
          100
        );
        expect(
          validatePlusMembershipOffer(inflatedMonthly).join('\n')
        ).toContain('must exceed monthly');

        expect(validatePlusMembershipOffer(baseline)).toEqual([]);
      }),
      { seed: 20_261_305, numRuns: 50 }
    );
  });
});

describe('pricing versioning: legacyCatalogPriceIds', () => {
  test('legacyCatalogPriceIds support handle matching and reject empty, duplicate, or colliding IDs', () => {
    const versioned = cloneOffer((d) => {
      const m = present(d.prices['subscription_monthly'], 'monthly');
      m.catalogPriceId = 'subscription_monthly_v2';
      m.legacyCatalogPriceIds = [
        'subscription_monthly',
        'subscription_monthly_v1',
      ];
      m.version = '2027-03';
    });
    expect(validatePlusMembershipOffer(versioned)).toEqual([]);
    const spec = present(versioned.prices['subscription_monthly'], 'monthly');
    expect(matchesOfferPriceHandle(spec, 'subscription_monthly_v2')).toBe(true);
    expect(matchesOfferPriceHandle(spec, 'subscription_monthly')).toBe(true);
    expect(matchesOfferPriceHandle(spec, 'subscription_monthly_v1')).toBe(true);
    expect(matchesOfferPriceHandle(spec, 'subscription_monthly_v9')).toBe(
      false
    );

    const colliding = cloneOffer((d) => {
      present(
        d.prices['subscription_monthly'],
        'monthly'
      ).legacyCatalogPriceIds = ['subscription_monthly'];
    });
    expect(validatePlusMembershipOffer(colliding).join('\n')).toContain(
      'repeats catalogPriceId'
    );

    const duplicate = cloneOffer((d) => {
      present(
        d.prices['subscription_monthly'],
        'monthly'
      ).legacyCatalogPriceIds = ['old_v1', 'old_v1'];
    });
    expect(validatePlusMembershipOffer(duplicate).join('\n')).toContain(
      'listed twice'
    );

    const emptyLegacy = cloneOffer((d) => {
      present(
        d.prices['subscription_monthly'],
        'monthly'
      ).legacyCatalogPriceIds = ['  '];
    });
    expect(validatePlusMembershipOffer(emptyLegacy).join('\n')).toContain(
      'must not contain empty IDs'
    );

    const emptyVersion = cloneOffer((d) => {
      present(d.prices['subscription_monthly'], 'monthly').version = '   ';
    });
    expect(validatePlusMembershipOffer(emptyVersion).join('\n')).toContain(
      'version: must not be empty'
    );
  });
});

describe('pricing validation: effectiveFrom and interval sanity', () => {
  test('validates effectiveFrom, monthly-only offers, and yearly bounds', () => {
    const invalidEffectiveFrom = cloneOffer((d) => {
      present(d.prices['subscription_monthly'], 'monthly').effectiveFrom =
        'not-a-date';
    });
    expect(
      validatePlusMembershipOffer(invalidEffectiveFrom).join('\n')
    ).toContain('effectiveFrom: must be a valid ISO timestamp');

    const monthlyOnly = cloneOffer((d) => {
      delete d.prices['subscription_yearly'];
      d.switchablePriceKeys = ['subscription_monthly'];
    });
    expect(validatePlusMembershipOffer(monthlyOnly)).toEqual([]);

    const cheapYearly = cloneOffer((d) => {
      const m = present(d.prices['subscription_monthly'], 'monthly');
      const y = present(d.prices['subscription_yearly'], 'yearly');
      y.unitAmount = m.unitAmount;
    });
    expect(validatePlusMembershipOffer(cheapYearly).join('\n')).toContain(
      'must exceed monthly'
    );

    const expensiveYearly = cloneOffer((d) => {
      const m = present(d.prices['subscription_monthly'], 'monthly');
      const y = present(d.prices['subscription_yearly'], 'yearly');
      y.unitAmount = m.unitAmount * 12 + 1;
    });
    expect(validatePlusMembershipOffer(expensiveYearly).join('\n')).toContain(
      'exceeds 12x monthly'
    );

    const partialYearlyOptions = cloneOffer((d) => {
      const y = present(d.prices['subscription_yearly'], 'yearly');
      delete y.currencyOptions['eur'];
    });
    expect(validatePlusMembershipOffer(partialYearlyOptions)).toEqual([]);
  });
});

function makeSubRow(id: string, updatedAt: string | null) {
  return {
    id,
    account_id: 'alice',
    provider: 'stripe',
    provider_subscription_id: `psub_${id}`,
    price_key: 'subscription_monthly',
    currency: 'usd',
    unit_amount_minor: 700,
    price_version: '2026-12',
    provider_price_id: 'price_1',
    status: 'active',
    current_period_end: '2027-01-01T00:00:00.000Z',
    cancel_at_period_end: 0,
    credit_cents: 0,
    canceled_at: null,
    disputed_at: null,
    confirmed_at: '2026-12-01T00:00:00.000Z',
    updated_at: updatedAt,
    deleted_at: null,
  };
}

function readRowIds(rows: readonly Record<string, unknown>[] | undefined) {
  return (rows ?? []).map((row) =>
    typeof row['id'] === 'string' ? row['id'] : ''
  );
}

const subEnv = {
  actorId: 'alice',
  deviceId: 'dev-1',
  accountId: 'alice',
  isAnon: false,
  now: () => new Date('2026-12-01T00:00:00.000Z'),
};

describe('mySubscription recency ordering and cache limit fallback', () => {
  test('orders by updated_at DESC NULLS LAST, id ASC when reading shared rows', async () => {
    const rows = [
      makeSubRow('sub_null_b', null),
      makeSubRow('sub_old', '2026-01-01T00:00:00.000Z'),
      makeSubRow('sub_tie_b', '2026-06-01T00:00:00.000Z'),
      makeSubRow('sub_tie_a', '2026-06-01T00:00:00.000Z'),
      makeSubRow('sub_tie_a', '2026-06-01T00:00:00.000Z'),
      makeSubRow('sub_null_a', null),
      makeSubRow('sub_new', '2026-12-01T00:00:00.000Z'),
    ];
    const result = await mySubscription.run(
      { db: { query: () => Promise.resolve(rows) }, env: subEnv },
      {}
    );
    expect(readRowIds(result['billing_subscriptions'])).toEqual([
      'sub_new',
      'sub_tie_a',
      'sub_tie_a',
      'sub_tie_b',
      'sub_old',
      'sub_null_a',
      'sub_null_b',
    ]);
  });

  test('falls back to direct query when shared rows exceed cache limit', async () => {
    const many = Array.from(
      { length: ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT + 1 },
      (_, i) => makeSubRow(`sub_${String(i).padStart(3, '0')}`, null)
    );
    let queries = 0;
    const result = await mySubscription.run(
      {
        db: {
          query: () =>
            new Promise((resolve) => {
              queries += 1;
              resolve(many);
            }),
        },
        env: subEnv,
      },
      {}
    );
    expect(queries).toBe(2);
    expect(result['billing_subscriptions']).toHaveLength(
      ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT + 1
    );
  });
});
