import { sampleBrandMark } from '@platform/ui-evidence-shared/identity-sample';
import {
  PRODUCT,
  type ProductIdentity,
} from '@product/product-identity-shared/product-identity';

export function syntheticIdentity(
  identity: ProductIdentity = PRODUCT
): ProductIdentity {
  return {
    ...identity,
    brand: {
      ...identity.brand,
      name: 'Northwind Arcade',
      shortName: 'Northwind',
      domain: 'northwind.example',
      securityContact: 'mailto:security@northwind.example',
      markSvg: sampleBrandMark(),
    },
  };
}
