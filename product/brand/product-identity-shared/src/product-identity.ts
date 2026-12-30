import raw from '@product/product-identity-shared-neutral/product-identity.json' with {
  type: 'json',
};
import { accessContentOf } from './access-content.ts';
import type { ProductIdentity } from './identity-schema.ts';

export type { ProductIdentity } from './identity-schema.ts';

export function offerNameOf(identity: ProductIdentity): string {
  return accessContentOf(identity).name;
}

export const PRODUCT: ProductIdentity = raw;
export const PRODUCT_NAME = PRODUCT.brand.name;
export const ACCESS_CONTENT = accessContentOf(PRODUCT);
export const OFFER_NAME = ACCESS_CONTENT.name;
export const NAMESPACE = PRODUCT.technical.namespace;
