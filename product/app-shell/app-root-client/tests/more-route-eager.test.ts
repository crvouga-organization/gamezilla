import { expect, test } from 'bun:test';
import { SHELL_ROUTE_TABLE } from '@product/app-root-client/route-table';

test('Settings (/more) is loaded eagerly so opening it never flashes a boot spinner', () => {
  const more = SHELL_ROUTE_TABLE.find((entry) => entry.path === '/more');
  expect(more).toBeDefined();
  expect(more !== undefined && 'preload' in more.component).toBe(false);
});

test('Settings stays deferred for the startup budget and can preload as soon as the app is usable', async () => {
  const source = await Bun.file(
    new URL('../src/more.tsx', import.meta.url)
  ).text();
  expect(source).toContain('deferredComponent');
  expect(source).toContain('SettingsLoading');
  expect(source).not.toContain('BootLoadingShell');
  const { DeferredSettings } = await import('@product/app-root-client/more');
  expect(typeof DeferredSettings.preload).toBe('function');
});

// regression: health-account-chunk-freezes-journeys
test('Account stays deferred and preloads as soon as the app is usable', async () => {
  const source = await Bun.file(
    new URL('../src/product-app.tsx', import.meta.url)
  ).text();
  expect(source).toContain('DeferredAccount.preload');
  const route = await Bun.file(
    new URL('../src/account-route.tsx', import.meta.url)
  ).text();
  expect(route).toContain('export const DeferredAccount');
  expect(route).toContain('deferredComponent');
});
