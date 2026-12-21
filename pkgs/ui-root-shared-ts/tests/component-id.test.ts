import { expect, test } from 'bun:test';
import { componentIdsEnabled } from '@pkgs/ui-root-shared-ts/component-id';

test('component probes default to development builds', () => {
  expect(componentIdsEnabled({ DEV: true })).toBe(true);
  expect(componentIdsEnabled({ DEV: false })).toBe(false);
  expect(componentIdsEnabled({})).toBe(false);
});

test('explicit test hook settings override both development and production defaults', () => {
  for (const DEV of [true, false]) {
    expect(componentIdsEnabled({ DEV, VITE_TEST_HOOKS: '0' })).toBe(false);
    expect(componentIdsEnabled({ DEV, VITE_TEST_HOOKS: '1' })).toBe(true);
  }
});
