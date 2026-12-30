import { describe, expect, test } from 'bun:test';
import type {
  OfferPriceSpec,
  SubscriptionOffer,
} from '@platform/payments-shared/offer';
import type {
  SubscriptionReading,
  SubscriptionStanding,
} from '@platform/payments-shared/precedence';
import {
  outranksSubscription,
  subscriptionGrantsEntitlement,
} from '@platform/payments-shared/precedence';
import {
  COUNTRY_TO_CURRENCY,
  CURRENCY_MINOR_UNIT_EXPONENTS,
  computeSavingsPercent,
  currencyForCountry,
  currencyForLocale,
  currencyMinorUnitExponent,
  extractRegionFromLocale,
  matchesOfferPriceHandle,
  offerSupportsCurrency,
  resolveOfferPrice,
} from '@platform/payments-shared/regional-pricing';
import type { SubscriptionStatus } from '@platform/payments-shared/subscription';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';

const FOURTEEN_CURRENCIES = [
  'usd',
  'eur',
  'gbp',
  'inr',
  'brl',
  'ngn',
  'zar',
  'kes',
  'aud',
  'cad',
  'mxn',
  'jpy',
  'sgd',
  'php',
] as const;

const FOURTEEN_CURRENCY_SET = new Set<string>(FOURTEEN_CURRENCIES);

const MONTHLY_OPTIONS: Readonly<
  Record<string, { readonly unitAmount: number }>
> = {
  eur: { unitAmount: 650 },
  gbp: { unitAmount: 570 },
  inr: { unitAmount: 49900 },
  brl: { unitAmount: 2090 },
  ngn: { unitAmount: 660000 },
  zar: { unitAmount: 12900 },
  kes: { unitAmount: 95000 },
  aud: { unitAmount: 1050 },
  cad: { unitAmount: 950 },
  mxn: { unitAmount: 11900 },
  jpy: { unitAmount: 1050 },
  sgd: { unitAmount: 930 },
  php: { unitAmount: 39000 },
};

const YEARLY_OPTIONS: Readonly<
  Record<string, { readonly unitAmount: number }>
> = {
  eur: { unitAmount: 5590 },
  gbp: { unitAmount: 4890 },
  inr: { unitAmount: 429900 },
  brl: { unitAmount: 20900 },
  ngn: { unitAmount: 6600000 },
  zar: { unitAmount: 129000 },
  kes: { unitAmount: 950000 },
  aud: { unitAmount: 8890 },
  cad: { unitAmount: 7990 },
  mxn: { unitAmount: 101900 },
  jpy: { unitAmount: 8990 },
  sgd: { unitAmount: 7990 },
  php: { unitAmount: 335000 },
};

const MONTHLY_SPEC: OfferPriceSpec = {
  key: 'subscription_monthly',
  catalogPriceId: 'subscription_monthly_v2',
  unitAmount: 700,
  currency: 'usd',
  interval: 'month',
  version: '2026-12',
  taxBehavior: 'exclusive',
  legacyCatalogPriceIds: ['subscription_monthly', 'subscription_monthly_v1'],
  currencyOptions: MONTHLY_OPTIONS,
};

const YEARLY_SPEC: OfferPriceSpec = {
  key: 'subscription_yearly',
  catalogPriceId: 'subscription_yearly_v2',
  unitAmount: 6000,
  currency: 'usd',
  interval: 'year',
  version: '2026-12',
  taxBehavior: 'exclusive',
  legacyCatalogPriceIds: ['subscription_yearly'],
  currencyOptions: YEARLY_OPTIONS,
};

const SAMPLE_OFFER: SubscriptionOffer = {
  product: {
    catalogProductId: 'subscription',
    name: 'Unlimited',
    description: 'Unlimited access.',
  },
  prices: {
    subscription_monthly: MONTHLY_SPEC,
    subscription_yearly: YEARLY_SPEC,
  },
  defaultPriceKey: 'subscription_monthly',
  switchablePriceKeys: ['subscription_monthly', 'subscription_yearly'],
  portal: {
    defaultReturnUrlPath: '/more/billing',
    businessProfileHeadline: 'Unlimited',
    cancellationReasons: ['too_expensive', 'other'],
  },
  callbackPath: '/api/billing/callback',
  callbackDescription: 'Billing callback',
};

const USD_ONLY_OFFER: SubscriptionOffer = {
  ...SAMPLE_OFFER,
  prices: {
    subscription_monthly: { ...MONTHLY_SPEC, currencyOptions: {} },
    subscription_yearly: { ...YEARLY_SPEC, currencyOptions: {} },
  },
};

const ALL_STATUSES: readonly (SubscriptionStatus | null)[] = [
  'active',
  'trialing',
  'delinquent',
  'incomplete',
  'ended',
  null,
];

const STANDING_ARB = fc.record({
  status: fc.constantFrom(...ALL_STATUSES),
  periodEndMs: fc.option(fc.integer({ min: 0, max: 100_000 }), { nil: null }),
});

const UPPER_LETTER = fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''));

const UNSUPPORTED_COUNTRY_ARB = fc
  .tuple(UPPER_LETTER, UPPER_LETTER)
  .map(([a, b]) => `${a}${b}`)
  .filter((code) => !Object.hasOwn(COUNTRY_TO_CURRENCY, code));

const CURRENCY_INPUT_ARB = fc.oneof(
  fc.constantFrom(...FOURTEEN_CURRENCIES),
  fc.constantFrom(...FOURTEEN_CURRENCIES).map((c) => ` ${c.toUpperCase()} `),
  fc.constantFrom('zzz', 'btc', '', '   ', null, undefined)
);

function checkBoundaryTriple(
  reading: SubscriptionReading,
  graceMs: number,
  confirmedAtMs: number | null,
  deadlineMs: number
): void {
  expect(
    subscriptionGrantsEntitlement(reading, {
      nowMs: deadlineMs - 1,
      graceMs,
      confirmedAtMs,
    })
  ).toBe(true);
  expect(
    subscriptionGrantsEntitlement(reading, {
      nowMs: deadlineMs,
      graceMs,
      confirmedAtMs,
    })
  ).toBe(true);
  expect(
    subscriptionGrantsEntitlement(reading, {
      nowMs: deadlineMs + 1,
      graceMs,
      confirmedAtMs,
    })
  ).toBe(false);
}

describe('regional pricing: exponents and country mapping', () => {
  test('minor-unit exponents are exact for all 14 currencies and case-insensitive', () => {
    for (const currency of FOURTEEN_CURRENCIES) {
      const expected = currency === 'jpy' ? 0 : 2;
      expect(CURRENCY_MINOR_UNIT_EXPONENTS[currency]).toBe(expected);
      expect(currencyMinorUnitExponent(currency)).toBe(expected);
      expect(currencyMinorUnitExponent(currency.toUpperCase())).toBe(expected);
      expect(currencyMinorUnitExponent(` ${currency} `)).toBe(expected);
      expect(offerSupportsCurrency(SAMPLE_OFFER, currency)).toBe(true);
    }
    expect(currencyMinorUnitExponent('kwd')).toBe(3);
    expect(currencyMinorUnitExponent('krw')).toBe(0);
    expect(currencyMinorUnitExponent('zzz')).toBe(2);
  });

  test('every country in COUNTRY_TO_CURRENCY maps to a supported currency', () => {
    const entries = Object.entries(COUNTRY_TO_CURRENCY);
    expect(entries.length).toBeGreaterThanOrEqual(38);
    for (const [country, expectedCurrency] of entries) {
      expect(FOURTEEN_CURRENCY_SET.has(expectedCurrency)).toBe(true);
      expect(currencyForCountry(country, SAMPLE_OFFER)).toBe(expectedCurrency);
      expect(currencyForCountry(country.toLowerCase(), SAMPLE_OFFER)).toBe(
        expectedCurrency
      );
      expect(currencyForLocale(`en-${country}`, SAMPLE_OFFER)).toBe(
        expectedCurrency
      );
      expect(
        currencyForLocale(`en_${country.toLowerCase()}`, SAMPLE_OFFER)
      ).toBe(expectedCurrency);
      expect(extractRegionFromLocale(`en-${country}`)).toBe(country);
    }
  });
});

describe('regional pricing: fallbacks and determinism', () => {
  test('property: unsupported countries, locales, and VPN fallbacks resolve to base currency', () => {
    assertProperty(
      'unsupported countries and locales fall back to usd',
      fc.property(
        UNSUPPORTED_COUNTRY_ARB,
        fc.constantFrom('en', 'fr', 'de', 'ja', 'pt'),
        (country, lang) => {
          expect(currencyForCountry(country, SAMPLE_OFFER)).toBe('usd');
          expect(currencyForLocale(`${lang}-${country}`, SAMPLE_OFFER)).toBe(
            'usd'
          );
          expect(currencyForLocale(lang, SAMPLE_OFFER)).toBe('usd');
          expect(currencyForCountry(null, SAMPLE_OFFER)).toBe('usd');
          expect(currencyForCountry(undefined, SAMPLE_OFFER)).toBe('usd');
          expect(currencyForCountry('', SAMPLE_OFFER)).toBe('usd');
          expect(currencyForLocale('zh-Hans', SAMPLE_OFFER)).toBe('usd');
        }
      ),
      { seed: 20_261_201, numRuns: 200 }
    );
  });

  test('countries whose currency is omitted from an offer fall back to base currency', () => {
    for (const country of Object.keys(COUNTRY_TO_CURRENCY)) {
      expect(currencyForCountry(country, USD_ONLY_OFFER)).toBe('usd');
    }
  });

  test('property: resolveOfferPrice is deterministic across all 14 currencies and fallback inputs', () => {
    assertProperty(
      'resolveOfferPrice determinism and invariants',
      fc.property(
        fc.constantFrom(MONTHLY_SPEC, YEARLY_SPEC),
        CURRENCY_INPUT_ARB,
        (spec, preferred) => {
          const first = resolveOfferPrice(spec, preferred);
          const second = resolveOfferPrice(spec, preferred);
          expect(first).toEqual(second);
          expect(first.exponent).toBe(
            currencyMinorUnitExponent(first.currency)
          );
          expect(first.unitAmount).toBeGreaterThan(0);
          expect(first.isRegional).toBe(first.currency !== spec.currency);
          expect(first.key).toBe(spec.key);
          expect(first.catalogPriceId).toBe(spec.catalogPriceId);
          expect(first.interval).toBe(spec.interval);
        }
      ),
      { seed: 20_261_202, numRuns: 300 }
    );
  });
});

describe('regional pricing: savings', () => {
  test('property: computeSavingsPercent is bounded in [1, 99] or null', () => {
    assertProperty(
      'computeSavingsPercent bounds',
      fc.property(
        fc.integer({ min: -10_000, max: 1_000_000 }),
        fc.integer({ min: 1, max: 15_000_000 }),
        (monthlyMinor, yearlyMinor) => {
          const savings = computeSavingsPercent(monthlyMinor, yearlyMinor);
          if (monthlyMinor <= 0 || yearlyMinor >= monthlyMinor * 12) {
            expect(savings).toBeNull();
            return;
          }
          if (savings !== null) {
            expect(Number.isInteger(savings)).toBe(true);
            expect(savings).toBeGreaterThanOrEqual(1);
            expect(savings).toBeLessThan(100);
          }
        }
      ),
      { seed: 20_261_203, numRuns: 500 }
    );
  });

  test('property: computeSavingsPercent is monotonic as yearly price increases', () => {
    assertProperty(
      'computeSavingsPercent monotonicity',
      fc.property(
        fc.integer({ min: 100, max: 500_000 }),
        fc.integer({ min: 1, max: 500_000 }),
        fc.integer({ min: 0, max: 500_000 }),
        (monthlyMinor, baseYearly, delta) => {
          const s1 = computeSavingsPercent(monthlyMinor, baseYearly) ?? 0;
          const s2 =
            computeSavingsPercent(monthlyMinor, baseYearly + delta) ?? 0;
          expect(s1).toBeGreaterThanOrEqual(s2);
        }
      ),
      { seed: 20_261_204, numRuns: 300 }
    );
  });
});

describe('regional pricing: handle matching', () => {
  test('property: matchesOfferPriceHandle accepts current and legacy handles and rejects others', () => {
    const knownHandles = new Set([
      MONTHLY_SPEC.catalogPriceId,
      ...(MONTHLY_SPEC.legacyCatalogPriceIds ?? []),
    ]);
    for (const handle of knownHandles) {
      expect(matchesOfferPriceHandle(MONTHLY_SPEC, handle)).toBe(true);
    }
    expect(matchesOfferPriceHandle(MONTHLY_SPEC, null)).toBe(false);
    expect(matchesOfferPriceHandle(MONTHLY_SPEC, undefined)).toBe(false);
    expect(matchesOfferPriceHandle(MONTHLY_SPEC, '')).toBe(false);
    const unknownArb = fc
      .string({ minLength: 1, maxLength: 40 })
      .filter((s) => !knownHandles.has(s));
    assertProperty(
      'unknown handles do not match',
      fc.property(unknownArb, (handle) => {
        expect(matchesOfferPriceHandle(MONTHLY_SPEC, handle)).toBe(false);
      }),
      { seed: 20_261_205, numRuns: 200 }
    );
  });
});

describe('entitlement precedence invariants', () => {
  test('property: outranksSubscription is irreflexive, antisymmetric, and transitive', () => {
    assertProperty(
      'outranksSubscription strict weak order',
      fc.property(
        STANDING_ARB,
        STANDING_ARB,
        STANDING_ARB,
        (
          a: SubscriptionStanding,
          b: SubscriptionStanding,
          c: SubscriptionStanding
        ) => {
          expect(outranksSubscription(a, a)).toBe(false);
          if (outranksSubscription(a, b)) {
            expect(outranksSubscription(b, a)).toBe(false);
          }
          if (outranksSubscription(a, b) && outranksSubscription(b, c)) {
            expect(outranksSubscription(a, c)).toBe(true);
          }
        }
      ),
      { seed: 20_261_206, numRuns: 1000 }
    );
  });

  test('property: periodEndMs + graceMs boundary at t-1, t, t+1 for delinquent and ended', () => {
    assertProperty(
      'periodEndMs + graceMs boundary',
      fc.property(
        fc.constantFrom('delinquent' as const, 'ended' as const),
        fc.integer({ min: 10_000, max: 10_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        (status, periodEndMs, graceMs) => {
          const reading: SubscriptionReading = {
            status,
            periodEndMs,
            verifiedAtMs: null,
          };
          checkBoundaryTriple(reading, graceMs, null, periodEndMs + graceMs);
          expect(
            subscriptionGrantsEntitlement(
              { status, periodEndMs: null, verifiedAtMs: null },
              { nowMs: periodEndMs + graceMs, graceMs, confirmedAtMs: null }
            )
          ).toBe(false);
        }
      ),
      { seed: 20_261_207, numRuns: 300 }
    );
  });
});

describe('entitlement grace boundary invariants: confirmedAtMs and verifiedThroughMs', () => {
  test('property: confirmedAtMs + graceMs boundary at t-1, t, t+1 across live and ended statuses', () => {
    assertProperty(
      'confirmedAtMs + graceMs boundary',
      fc.property(
        fc.constantFrom(
          'active' as const,
          'trialing' as const,
          'delinquent' as const,
          'ended' as const
        ),
        fc.integer({ min: 10_000, max: 5_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        (status, confirmedAtMs, graceMs) => {
          const reading: SubscriptionReading = {
            status,
            periodEndMs: confirmedAtMs + graceMs + 500_000,
            verifiedAtMs: null,
          };
          checkBoundaryTriple(
            reading,
            graceMs,
            confirmedAtMs,
            confirmedAtMs + graceMs
          );
        }
      ),
      { seed: 20_261_208, numRuns: 300 }
    );
  });

  test('property: verifiedThroughMs + graceMs boundary at t-1, t, t+1 for active and trialing', () => {
    assertProperty(
      'verifiedThroughMs + graceMs boundary',
      fc.property(
        fc.constantFrom('active' as const, 'trialing' as const),
        fc.integer({ min: 10_000, max: 5_000_000 }),
        fc.option(fc.integer({ min: 10_000, max: 5_000_000 }), { nil: null }),
        fc.integer({ min: 0, max: 1_000_000 }),
        (status, verifiedAtMs, periodEndMs, graceMs) => {
          const reading: SubscriptionReading = {
            status,
            periodEndMs,
            verifiedAtMs,
          };
          const throughMs = Math.max(verifiedAtMs, periodEndMs ?? verifiedAtMs);
          checkBoundaryTriple(reading, graceMs, null, throughMs + graceMs);
        }
      ),
      { seed: 20_261_209, numRuns: 300 }
    );
  });
});

describe('entitlement grace boundary invariants: non-granting statuses', () => {
  test('property: incomplete and null statuses never grant access at any boundary', () => {
    const inputArb = fc.record({
      status: fc.constantFrom('incomplete' as const, null),
      periodEndMs: fc.option(fc.integer({ min: 10_000, max: 5_000_000 }), {
        nil: null,
      }),
      verifiedAtMs: fc.option(fc.integer({ min: 10_000, max: 5_000_000 }), {
        nil: null,
      }),
      confirmedAtMs: fc.option(fc.integer({ min: 10_000, max: 5_000_000 }), {
        nil: null,
      }),
      graceMs: fc.integer({ min: 0, max: 1_000_000 }),
    });
    assertProperty(
      'incomplete and null never grant access',
      fc.property(inputArb, (input) => {
        const reading: SubscriptionReading = {
          status: input.status,
          periodEndMs: input.periodEndMs,
          verifiedAtMs: input.verifiedAtMs,
        };
        const pivot =
          input.periodEndMs ??
          input.verifiedAtMs ??
          input.confirmedAtMs ??
          10_000;
        for (const delta of [-1, 0, 1]) {
          expect(
            subscriptionGrantsEntitlement(reading, {
              nowMs: pivot + delta,
              graceMs: input.graceMs,
              confirmedAtMs: input.confirmedAtMs,
            })
          ).toBe(false);
        }
      }),
      { seed: 20_261_210, numRuns: 300 }
    );
  });
});
