import raw from '@product/product-identity-shared-neutral/product-identity.json' with {
  type: 'json',
};
import type { ProductIdentity } from './identity-schema.ts';

export type { ProductIdentity } from './identity-schema.ts';

export function membershipNameOf(identity: ProductIdentity): string {
  return identity.brand.membershipName ?? 'Supporter';
}

export const PRODUCT: ProductIdentity = raw;
export const PRODUCT_NAME = PRODUCT.brand.name;
export const MEMBERSHIP_NAME = membershipNameOf(PRODUCT);
export const NAMESPACE = PRODUCT.technical.namespace;
