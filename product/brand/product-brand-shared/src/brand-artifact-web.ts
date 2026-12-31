import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import type { ProductIdentity } from '@product/product-identity-shared/product-identity';
import type { BrandArtifact } from './brand-artifacts.ts';
import { renderBrandMark } from './brand-mark.ts';

const MANIFEST_ICONS = [192, 512].flatMap((size) =>
  (['any', 'maskable'] as const).map((purpose) => ({
    src: `/pwa/manifest-icon-${size}.maskable.png`,
    sizes: `${size}x${size}`,
    type: 'image/png',
    purpose,
  }))
);

const MANIFEST_SHORTCUTS = [{ name: 'Play now', url: '/play' }];

function renderWebManifest(identity: ProductIdentity, canvas: string): string {
  const manifest = {
    name: identity.brand.name,
    short_name: identity.brand.shortName,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: canvas,
    theme_color: canvas,
    icons: MANIFEST_ICONS,
    shortcuts: MANIFEST_SHORTCUTS,
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

const SECURITY_TXT_EXPIRES = '2027-10-20T00:00:00.000Z';

function renderSecurityTxt(identity: ProductIdentity): string {
  return [
    `Contact: ${identity.brand.securityContact}`,
    `Expires: ${SECURITY_TXT_EXPIRES}`,
    'Preferred-Languages: en',
    `Canonical: ${webOrigin(identity)}/.well-known/security.txt`,
    '',
  ].join('\n');
}

export const WEB_BRAND_ARTIFACTS: readonly BrandArtifact[] = [
  {
    path: 'apps/client/public/pwa/mark.svg',
    render: renderBrandMark,
  },
  {
    path: 'apps/client/public/pwa/manifest.webmanifest',
    render: renderWebManifest,
  },
  {
    path: 'apps/stack/public/pwa/mark.svg',
    render: renderBrandMark,
  },
  {
    path: 'apps/stack/public/pwa/manifest.webmanifest',
    render: renderWebManifest,
  },
  {
    path: 'apps/stack/public/.well-known/security.txt',
    render: renderSecurityTxt,
  },
];
