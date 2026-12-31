import type { ProductIdentity } from './identity-schema.ts';

export type AccessConfiguration = NonNullable<ProductIdentity['access']>;
export type AccessCopy = NonNullable<AccessConfiguration['copy']>;

export function accessContentOf(identity: ProductIdentity) {
  const copy = identity.access?.copy ?? {};
  const name = copy.name ?? 'Supporter';
  const badge = copy.badge ?? name;
  const format = (template: string, days?: number) =>
    template.replace(/\{(product|name|badge|days)\}/g, (token) => {
      if (token === '{name}') return name;
      if (token === '{badge}') return badge;
      if (token === '{days}') return days === undefined ? token : String(days);
      return identity.brand.name;
    });
  return {
    name,
    badge,
    description: format(
      copy.description ??
        copy.summary ??
        'Everyone can play and host the same games for free without ads. Your support helps keep {product} that way.'
    ),
    portalHeadline: format(copy.portalHeadline ?? '{product} {name}'),
    callbackDescription: format(
      copy.callbackDescription ?? '{product} {name} payment updates'
    ),
    text(key: keyof AccessCopy, fallback: string, days?: number) {
      const override = copy[key];
      return override === undefined ? fallback : format(override, days);
    },
  };
}
