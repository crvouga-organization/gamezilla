import { expect, test } from 'bun:test';
import { materializedIdentity } from './materialize-product-identity-input';

// regression: verification-fixture-production-import
test('verification is explicit and ignores externally supplied branding', () => {
  expect(materializedIdentity('{broken', true)).toEqual(
    materializedIdentity(undefined, true)
  );
  expect(() => materializedIdentity('{broken', false)).toThrow('valid JSON');
  expect(() => materializedIdentity(undefined, false)).toThrow('required');
});

test('configured builds reconcile legacy artwork without changing registrations', () => {
  const desired = materializedIdentity(undefined, true);
  const legacy = {
    ...desired,
    brand: {
      ...desired.brand,
      markSvg: '<svg></svg>',
      backgroundColor: '#ffffff',
    },
  };
  expect(materializedIdentity(JSON.stringify(legacy), false)).toEqual(desired);
});
