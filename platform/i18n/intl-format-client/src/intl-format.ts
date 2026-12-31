import { createBoundedCache } from '@platform/cache-shared/bounded-cache';

const CAPACITY_PER_KIND = 32;

type Locale = string | undefined;

function formatterKey(locale: Locale, options: object | undefined): string {
  const entries = Object.entries(options ?? {})
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([locale, entries]);
}

function formatterCache<Options extends object, Formatter>(
  create: (locale: Locale, options: Options | undefined) => Formatter
): (locale: Locale, options?: Options) => Formatter {
  const cache = createBoundedCache<string, Formatter>(CAPACITY_PER_KIND);
  return (locale, options) => {
    const key = formatterKey(locale, options);
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const created = create(locale, options);
    cache.set(key, created);
    return created;
  };
}

export const dateTimeFormat = formatterCache<
  Intl.DateTimeFormatOptions,
  Intl.DateTimeFormat
>((locale, options) => new Intl.DateTimeFormat(locale, options));

export const numberFormat = formatterCache<
  Intl.NumberFormatOptions,
  Intl.NumberFormat
>((locale, options) => new Intl.NumberFormat(locale, options));

export const pluralRules = formatterCache<
  Intl.PluralRulesOptions,
  Intl.PluralRules
>((locale, options) => new Intl.PluralRules(locale, options));

export const collator = formatterCache<Intl.CollatorOptions, Intl.Collator>(
  (locale, options) => new Intl.Collator(locale, options)
);

export const relativeTimeFormat = formatterCache<
  Intl.RelativeTimeFormatOptions,
  Intl.RelativeTimeFormat
>((locale, options) => new Intl.RelativeTimeFormat(locale, options));

export const listFormat = formatterCache<
  Intl.ListFormatOptions,
  Intl.ListFormat
>((locale, options) => new Intl.ListFormat(locale, options));

export const segmenter = formatterCache<Intl.SegmenterOptions, Intl.Segmenter>(
  (locale, options) => new Intl.Segmenter(locale, options)
);

const FALLBACK_LOCALE = 'en';

type OrdinalSuffixes = Readonly<Partial<Record<Intl.LDMLPluralRule, string>>>;

const SUFFIXES: Readonly<Record<string, OrdinalSuffixes>> = {
  en: { one: 'st', two: 'nd', few: 'rd', other: 'th' },
};

function rulesFor(locale: string): Intl.PluralRules {
  try {
    return pluralRules(locale, { type: 'ordinal' });
  } catch {
    return pluralRules(FALLBACK_LOCALE, { type: 'ordinal' });
  }
}

export function formatOrdinal(place: number, locale: string): string {
  const language = locale.split('-')[0]?.toLowerCase() ?? '';
  const suffixes = SUFFIXES[language];
  if (suffixes === undefined) return String(place);
  const suffix = suffixes[rulesFor(locale).select(place)] ?? suffixes.other;
  return `${place}${suffix ?? ''}`;
}
