import type { OfferPriceSpec, PlusMembershipOffer, TaxBehavior } from './offer';

export const CURRENCY_MINOR_UNIT_EXPONENTS: Readonly<Record<string, number>> = {
  bif: 0,
  clp: 0,
  djf: 0,
  gnf: 0,
  jpy: 0,
  kmf: 0,
  krw: 0,
  mga: 0,
  pyg: 0,
  rwf: 0,
  ugx: 0,
  vnd: 0,
  vuv: 0,
  xaf: 0,
  xof: 0,
  xpf: 0,
  bhd: 3,
  jod: 3,
  kwd: 3,
  omr: 3,
  tnd: 3,
  aud: 2,
  brl: 2,
  cad: 2,
  chf: 2,
  cny: 2,
  czk: 2,
  dkk: 2,
  eur: 2,
  gbp: 2,
  hkd: 2,
  huf: 2,
  idr: 2,
  ils: 2,
  inr: 2,
  kes: 2,
  mxn: 2,
  myr: 2,
  ngn: 2,
  nok: 2,
  nzd: 2,
  php: 2,
  pln: 2,
  ron: 2,
  sar: 2,
  sek: 2,
  sgd: 2,
  thb: 2,
  try: 2,
  twd: 2,
  usd: 2,
  zar: 2,
};

const EUROZONE_COUNTRIES = [
  'AD',
  'AT',
  'BE',
  'BG',
  'CY',
  'DE',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MC',
  'MT',
  'NL',
  'PT',
  'SI',
  'SK',
  'SM',
  'VA',
] as const;

export const COUNTRY_TO_CURRENCY: Readonly<Record<string, string>> = {
  AU: 'aud',
  BR: 'brl',
  CA: 'cad',
  GB: 'gbp',
  IN: 'inr',
  JP: 'jpy',
  KE: 'kes',
  MX: 'mxn',
  NG: 'ngn',
  PH: 'php',
  SG: 'sgd',
  US: 'usd',
  ZA: 'zar',
  ...Object.fromEntries(EUROZONE_COUNTRIES.map((code) => [code, 'eur'])),
};

export function currencyMinorUnitExponent(currency: string): number {
  const normalized = currency.trim().toLowerCase();
  return CURRENCY_MINOR_UNIT_EXPONENTS[normalized] ?? 2;
}

export function extractRegionFromLocale(
  locale: string | null | undefined
): string | null {
  if (!locale) return null;
  const parts = locale.trim().replace(/_/g, '-').split('-');
  for (let i = 1; i < parts.length; i++) {
    const segment = parts[i];
    if (segment !== undefined && /^[A-Za-z]{2}$/.test(segment)) {
      return segment.toUpperCase();
    }
  }
  return null;
}

export function offerSupportsCurrency(
  offer: PlusMembershipOffer,
  currency: string
): boolean {
  const normalized = currency.trim().toLowerCase();
  const baseSpec = offer.prices[offer.defaultPriceKey];
  if (!baseSpec) return false;
  if (baseSpec.currency === normalized) return true;
  return Object.hasOwn(baseSpec.currencyOptions, normalized);
}

export function currencyForCountry(
  countryCode: string | null | undefined,
  offer: PlusMembershipOffer
): string {
  const baseCurrency = offer.prices[offer.defaultPriceKey]?.currency ?? 'usd';
  if (!countryCode) return baseCurrency;
  const mapped = COUNTRY_TO_CURRENCY[countryCode.trim().toUpperCase()];
  if (!mapped) return baseCurrency;
  return offerSupportsCurrency(offer, mapped) ? mapped : baseCurrency;
}

export function currencyForLocale(
  locale: string | null | undefined,
  offer: PlusMembershipOffer
): string {
  const region = extractRegionFromLocale(locale);
  return currencyForCountry(region, offer);
}

export type ResolvedOfferPrice = {
  readonly key: string;
  readonly catalogPriceId: string;
  readonly unitAmount: number;
  readonly currency: string;
  readonly interval: 'month' | 'year';
  readonly isRegional: boolean;
  readonly exponent: number;
  readonly taxBehavior: TaxBehavior;
  readonly version: string;
};

export function resolveOfferPrice(
  spec: OfferPriceSpec,
  preferredCurrency?: string | null
): ResolvedOfferPrice {
  const normalized = preferredCurrency?.trim().toLowerCase();
  const option =
    normalized && normalized !== spec.currency
      ? spec.currencyOptions[normalized]
      : undefined;
  const currency =
    option !== undefined && normalized ? normalized : spec.currency;
  const unitAmount = option !== undefined ? option.unitAmount : spec.unitAmount;
  return {
    key: spec.key,
    catalogPriceId: spec.catalogPriceId,
    unitAmount,
    currency,
    interval: spec.interval,
    isRegional: option !== undefined,
    exponent: currencyMinorUnitExponent(currency),
    taxBehavior: spec.taxBehavior ?? 'unspecified',
    version: spec.version ?? '1',
  };
}

export function computeSavingsPercent(
  monthlyMinor: number,
  yearlyMinor: number
): number | null {
  const fullYear = monthlyMinor * 12;
  if (fullYear <= 0 || yearlyMinor <= 0 || yearlyMinor >= fullYear) return null;
  const saved = Math.min(
    99,
    Math.round(((fullYear - yearlyMinor) / fullYear) * 100)
  );
  return saved > 0 ? saved : null;
}

export function matchesOfferPriceHandle(
  spec: OfferPriceSpec,
  handle: string | null | undefined
): boolean {
  if (!handle) return false;
  if (spec.catalogPriceId === handle) return true;
  return spec.legacyCatalogPriceIds?.includes(handle) ?? false;
}
