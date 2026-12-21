import type {
  OfferPriceSpec,
  PlusMembershipOffer,
} from '@pkgs/billing-root-shared-ts/offer';
import { currencyMinorUnitExponent } from '@pkgs/billing-root-shared-ts/regional-pricing';

const CURRENCY = /^[a-z]{3}$/;

function isMinorUnits(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function checkVersionFields(
  price: OfferPriceSpec,
  at: string,
  out: string[]
): void {
  if (price.version !== undefined && price.version.trim().length === 0) {
    out.push(`${at}.version: must not be empty when provided`);
  }
  if (
    price.effectiveFrom !== undefined &&
    Number.isNaN(Date.parse(price.effectiveFrom))
  ) {
    out.push(
      `${at}.effectiveFrom: must be a valid ISO timestamp, got '${price.effectiveFrom}'`
    );
  }
  if (price.legacyCatalogPriceIds !== undefined) {
    const seen = new Set<string>();
    for (const legacyId of price.legacyCatalogPriceIds) {
      if (legacyId.trim().length === 0) {
        out.push(`${at}.legacyCatalogPriceIds: must not contain empty IDs`);
      } else if (legacyId === price.catalogPriceId) {
        out.push(
          `${at}.legacyCatalogPriceIds: '${legacyId}' repeats catalogPriceId`
        );
      } else if (seen.has(legacyId)) {
        out.push(`${at}.legacyCatalogPriceIds: '${legacyId}' is listed twice`);
      }
      seen.add(legacyId);
    }
  }
}

function checkIntervalSanity(offer: PlusMembershipOffer, out: string[]): void {
  const monthly = Object.values(offer.prices).find(
    (spec) => spec.interval === 'month'
  );
  const yearly = Object.values(offer.prices).find(
    (spec) => spec.interval === 'year'
  );
  if (!monthly || !yearly) return;
  if (monthly.currency === yearly.currency) {
    if (yearly.unitAmount <= monthly.unitAmount) {
      out.push(
        `prices.${yearly.key}: yearly unitAmount (${yearly.unitAmount}) must exceed monthly (${monthly.unitAmount})`
      );
    }
    if (yearly.unitAmount > monthly.unitAmount * 12) {
      out.push(
        `prices.${yearly.key}: yearly unitAmount (${yearly.unitAmount}) exceeds 12x monthly (${monthly.unitAmount * 12})`
      );
    }
  }
  for (const [code, monthOpt] of Object.entries(monthly.currencyOptions)) {
    const yearOpt = yearly.currencyOptions[code];
    if (!yearOpt) continue;
    if (yearOpt.unitAmount <= monthOpt.unitAmount) {
      out.push(
        `prices.${yearly.key}.currencyOptions.${code}: yearly unitAmount (${yearOpt.unitAmount}) must exceed monthly (${monthOpt.unitAmount})`
      );
    }
    if (yearOpt.unitAmount > monthOpt.unitAmount * 12) {
      out.push(
        `prices.${yearly.key}.currencyOptions.${code}: yearly unitAmount (${yearOpt.unitAmount}) exceeds 12x monthly (${monthOpt.unitAmount * 12}) — check minor-unit scaling (exponent ${currencyMinorUnitExponent(code)})`
      );
    }
  }
}

function checkPrices(offer: PlusMembershipOffer, out: string[]): void {
  const catalogPriceIds = new Map<string, string>();
  for (const [key, price] of Object.entries(offer.prices)) {
    const at = `prices.${key}`;
    if (price.key !== key) {
      out.push(`${at}: key is '${price.key}', but it is stored under '${key}'`);
    }
    const seen = catalogPriceIds.get(price.catalogPriceId);
    if (seen !== undefined) {
      out.push(
        `${at}: catalogPriceId '${price.catalogPriceId}' is already used by '${seen}' — the provider treats it as a unique handle`
      );
    }
    catalogPriceIds.set(price.catalogPriceId, key);
    if (!isMinorUnits(price.unitAmount)) {
      out.push(
        `${at}: unitAmount must be a positive integer in minor units, got ${String(price.unitAmount)}`
      );
    }
    if (!CURRENCY.test(price.currency)) {
      out.push(
        `${at}: currency must be a lowercase ISO code, got '${price.currency}'`
      );
    }
    if (
      price.trialPeriodDays !== undefined &&
      !Number.isInteger(price.trialPeriodDays)
    ) {
      out.push(`${at}: trialPeriodDays must be a whole number of days`);
    }
    checkVersionFields(price, at, out);
    checkCurrencyOptions(price.currency, price.currencyOptions, at, out);
  }
  checkIntervalSanity(offer, out);
}

function checkCurrencyOptions(
  base: string,
  options: PlusMembershipOffer['prices'][string]['currencyOptions'],
  at: string,
  out: string[]
): void {
  for (const [code, option] of Object.entries(options)) {
    if (!CURRENCY.test(code)) {
      out.push(`${at}.currencyOptions: '${code}' is not a lowercase ISO code`);
    }
    if (code === base) {
      out.push(
        `${at}.currencyOptions: '${code}' repeats the price's own currency, which the provider rejects`
      );
    }
    if (!isMinorUnits(option.unitAmount)) {
      out.push(
        `${at}.currencyOptions.${code}: unitAmount must be a positive integer in minor units`
      );
    }
  }
}

function checkPaths(offer: PlusMembershipOffer, out: string[]): void {
  for (const [label, value] of [
    ['callbackPath', offer.callbackPath],
    ['portal.defaultReturnUrlPath', offer.portal.defaultReturnUrlPath],
  ] as const) {
    if (!value.startsWith('/')) {
      out.push(`${label}: must be an absolute path, got '${value}'`);
    }
    if (value.includes('://')) {
      out.push(`${label}: must be a path, not an origin — got '${value}'`);
    }
  }
}

export function validatePlusMembershipOffer(
  offer: PlusMembershipOffer
): readonly string[] {
  const out: string[] = [];
  const keys = Object.keys(offer.prices);
  if (keys.length === 0) out.push('prices: the offer sells nothing');
  if (!Object.hasOwn(offer.prices, offer.defaultPriceKey)) {
    out.push(
      `defaultPriceKey: '${offer.defaultPriceKey}' is not one of ${keys.join(', ') || '(none)'}`
    );
  }
  for (const key of offer.switchablePriceKeys) {
    if (!Object.hasOwn(offer.prices, key)) {
      out.push(`switchablePriceKeys: '${key}' is not a declared price`);
    }
  }
  if (!offer.switchablePriceKeys.includes(offer.defaultPriceKey)) {
    out.push(
      `switchablePriceKeys: must include the default '${offer.defaultPriceKey}', or nobody can switch back to it`
    );
  }
  if (offer.product.catalogProductId.length === 0) {
    out.push('product.catalogProductId: must not be empty');
  }
  if (
    new Set(offer.portal.cancellationReasons).size !==
    offer.portal.cancellationReasons.length
  ) {
    out.push('portal.cancellationReasons: a reason is listed twice');
  }
  checkPrices(offer, out);
  checkPaths(offer, out);
  return out;
}
