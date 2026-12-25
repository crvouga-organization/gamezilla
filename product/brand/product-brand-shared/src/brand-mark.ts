import {
  PRODUCT,
  type ProductIdentity,
} from '@libs/product-identity-shared-ts/product-identity';
import { identityArtwork } from '@pkgs/ui-evidence-shared-ts/documents';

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
