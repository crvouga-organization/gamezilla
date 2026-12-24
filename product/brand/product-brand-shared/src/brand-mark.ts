import {
  PRODUCT,
  type ProductIdentity,
} from '@product/product-identity-shared/product-identity';
import { identityArtwork } from '@platform/ui-evidence-shared/documents';

export function renderBrandMark(identity: ProductIdentity = PRODUCT): string {
  return identityArtwork({
    mark: identity.brand.markSvg,
    usage: 'named',
    name: identity.brand.name,
  });
}

export function brandMarkSource(identity: ProductIdentity = PRODUCT): string {
  return `data:image/svg+xml,${encodeURIComponent(renderBrandMark(identity))}`;
}
