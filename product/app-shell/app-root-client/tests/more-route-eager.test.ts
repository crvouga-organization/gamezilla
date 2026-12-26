import { expect, test } from 'bun:test';
import { SHELL_ROUTE_TABLE } from '@product/app-root-client/route-table';

test('Settings (/more) is loaded eagerly so opening it never flashes a boot spinner', () => {
  const more = SHELL_ROUTE_TABLE.find((entry) => entry.path === '/more');
  expect(more).toBeDefined();
  expect(more !== undefined && 'preload' in more.component).toBe(false);
});

// regression: health-settings-deferred-boot-spinner
test('the Settings screen itself is eager so a return visit never waits on its chunk', async () => {
  const source = await Bun.file(
    new URL('../src/more.tsx', import.meta.url)
  ).text();
  expect(source).not.toContain('deferredComponent');
  expect(source).toContain("from './settings-screen'");
});
