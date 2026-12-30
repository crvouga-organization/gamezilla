import { describe, expect, test } from 'bun:test';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import {
  computeSavingsPercent,
  currencyForCountry,
  currencyForLocale,
  extractRegionFromLocale,
  matchesOfferPriceHandle,
  offerSupportsCurrency,
  resolveOfferPrice,
} from '@platform/payments-shared/regional-pricing';

const emptyOffer: SubscriptionOffer = {
  product: {
    catalogProductId: 'offer',
    name: 'Sample offer',
    description: 'Sample offer',
  },
  prices: {},
  defaultPriceKey: 'missing',
  switchablePriceKeys: [],
  portal: {
    businessProfileHeadline: 'Sample offer',
    defaultReturnUrlPath: '/more/billing',
    cancellationReasons: [],
  },
  callbackPath: '/api/billing/callback',
  callbackDescription: 'Sample offer',
};

const usdOnlyOffer: SubscriptionOffer = {
  ...emptyOffer,
  defaultPriceKey: 'monthly',
  switchablePriceKeys: ['monthly'],
  prices: {
    monthly: {
      key: 'monthly',
      catalogPriceId: 'monthly',
      unitAmount: 700,
      currency: 'usd',
      interval: 'month',
      currencyOptions: {},
    },
  },
};

describe('regional pricing edge branches', () => {
  test('handles missing defaults, unsupported currencies, and locale script tags', () => {
    expect(offerSupportsCurrency(emptyOffer, 'usd')).toBe(false);
    expect(currencyForCountry('US', emptyOffer)).toBe('usd');
    expect(currencyForCountry(null, emptyOffer)).toBe('usd');
    expect(offerSupportsCurrency(usdOnlyOffer, 'usd')).toBe(true);
    expect(offerSupportsCurrency(usdOnlyOffer, 'eur')).toBe(false);
    expect(currencyForCountry('DE', usdOnlyOffer)).toBe('usd');
    expect(currencyForCountry('ZZ', usdOnlyOffer)).toBe('usd');
    expect(currencyForLocale('zh_Hans_CN', usdOnlyOffer)).toBe('usd');
    expect(extractRegionFromLocale(null)).toBeNull();
    expect(extractRegionFromLocale('en')).toBeNull();
    expect(extractRegionFromLocale('zh_Hans_CN')).toBe('CN');
  });

  test('resolves defaults, zero savings, and offer handle matching', () => {
    const spec = usdOnlyOffer.prices['monthly'];
    if (spec === undefined) throw new Error('expected spec');
    expect(resolveOfferPrice(spec)).toMatchObject({
      currency: 'usd',
      unitAmount: 700,
      isRegional: false,
      taxBehavior: 'unspecified',
      version: '1',
    });
    expect(resolveOfferPrice(spec, 'usd').isRegional).toBe(false);
    expect(computeSavingsPercent(0, 100)).toBeNull();
    expect(computeSavingsPercent(100, 0)).toBeNull();
    expect(computeSavingsPercent(100, 1200)).toBeNull();
    expect(computeSavingsPercent(1000, 11999)).toBeNull();
    expect(matchesOfferPriceHandle(spec, null)).toBe(false);
    expect(matchesOfferPriceHandle(spec, 'monthly')).toBe(true);
    expect(matchesOfferPriceHandle(spec, 'legacy')).toBe(false);
  });
});
