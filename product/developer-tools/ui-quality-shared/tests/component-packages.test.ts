import { expect, test } from 'bun:test';
import {
  isComponentPackage,
  isFeaturePackage,
  PRODUCT_COMPONENT_PACKAGES,
} from '@product/ui-quality-shared/component-packages';

test('a component package stays one in either tier', () => {
  for (const name of PRODUCT_COMPONENT_PACKAGES)
    for (const tier of ['platform', 'product']) {
      expect(isComponentPackage({ name, tier })).toBe(true);
      expect(isFeaturePackage({ name, tier })).toBe(false);
    }
});

test('other product packages hold features and apps hold neither', () => {
  const name = '@product/widget-client';
  expect(isFeaturePackage({ name, tier: 'product' })).toBe(true);
  expect(isComponentPackage({ name, tier: 'product' })).toBe(false);
  expect(isFeaturePackage({ name, tier: 'apps' })).toBe(false);
  expect(isComponentPackage({ name, tier: 'apps' })).toBe(false);
  expect(isComponentPackage({ name, tier: 'platform' })).toBe(true);
});
