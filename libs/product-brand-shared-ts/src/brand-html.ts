import {
  PRODUCT,
  type ProductIdentity,
} from '@libs/product-identity-shared-ts/product-identity';
import { identityArtwork } from '@pkgs/ui-evidence-shared-ts/documents';

export function productDescription(name: string): string {
  return `${name} is a place to play board and puzzle games with friends, including chess, in the browser.`;
}

export function renderBrandHtml(
  html: string,
  identity: ProductIdentity = PRODUCT
): string {
  const name = escapeHtml(identity.brand.name);
  return html
    .replaceAll('%BRAND_NAME%', name)
    .replaceAll('%BRAND_MARK%', () =>
      identityArtwork({ mark: identity.brand.markSvg, usage: 'decorative' })
    )
    .replaceAll('%BRAND_DESCRIPTION%', productDescription(name))
    .replaceAll('%PRODUCT_DOMAIN%', escapeHtml(identity.brand.domain));
}

export function brandHtmlPlugin(identity: ProductIdentity = PRODUCT): {
  readonly name: string;
  readonly transformIndexHtml: (html: string) => string;
} {
  return {
    name: 'product-identity-html',
    transformIndexHtml: (html) => renderBrandHtml(html, identity),
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function privacyContact(domain: string): string {
  return `mailto:privacy@${domain}`;
}
