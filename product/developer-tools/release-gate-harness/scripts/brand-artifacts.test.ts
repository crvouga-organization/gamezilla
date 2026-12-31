import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COLOR_PALETTE } from '@platform/ui-shared/color-palette';
import { BRAND_ARTIFACTS } from '@product/product-brand-shared/brand-artifacts';
import { syntheticIdentity } from '@product/product-brand-shared/synthetic-identity';
import { PRODUCT } from '@product/product-identity-shared/product-identity';

const ROOT = join(import.meta.dir, '../../../..');
const FIX =
  'bun run product/developer-tools/release-gate-harness/scripts/generate-brand-artifacts.ts';

describe('generated brand artifacts', () => {
  for (const artifact of BRAND_ARTIFACTS)
    test(`${artifact.path} is exactly what the identity generates (${FIX})`, () => {
      const path = join(ROOT, artifact.path);
      expect(existsSync(path)).toBe(true);
      expect(readFileSync(path, 'utf8')).toBe(
        artifact.render(PRODUCT, COLOR_PALETTE.background)
      );
    });

  test('installed launches paint the app canvas under any configured identity', () => {
    const configured = syntheticIdentity();
    const identity = {
      ...configured,
      brand: {
        ...configured.brand,
        themeColor: '#ffeedd',
        backgroundColor: '#000000',
      },
    };
    const manifest = BRAND_ARTIFACTS.find((artifact) =>
      artifact.path.endsWith('.webmanifest')
    );
    expect(
      JSON.parse(manifest?.render(identity, COLOR_PALETTE.background) ?? 'null')
    ).toMatchObject({
      name: identity.brand.name,
      short_name: identity.brand.shortName,
      background_color: COLOR_PALETTE.background,
      theme_color: COLOR_PALETTE.background,
      shortcuts: [{ name: 'Play now', url: '/play' }],
    });
  });

  test('every artifact follows a rebrand and keeps no trace of the old brand', () => {
    const synthetic = syntheticIdentity();
    const external = [
      synthetic.external.appleBundleId,
      synthetic.external.deepLinkScheme,
      synthetic.external.sourceRepository,
    ].sort((a, b) => b.length - a.length);
    for (const artifact of BRAND_ARTIFACTS) {
      let text = artifact.render(synthetic, COLOR_PALETTE.background);
      for (const value of external) text = text.replaceAll(value, '');
      expect(text).not.toContain(PRODUCT.brand.name);
      expect(text).not.toContain(PRODUCT.brand.domain);
      const rendered = artifact.render(synthetic, COLOR_PALETTE.background);
      expect(
        rendered.includes(synthetic.brand.name) ||
          rendered.includes(synthetic.brand.domain)
      ).toBe(true);
    }
  });
});
