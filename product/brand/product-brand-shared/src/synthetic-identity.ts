import {
  PRODUCT,
  type ProductIdentity,
} from '@libs/product-identity-shared-ts/product-identity';
import { sampleBrandMark } from '@pkgs/ui-evidence-shared-ts/identity-sample';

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
